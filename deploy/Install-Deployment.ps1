<#
.SYNOPSIS
  One-time preparation of the VPS for BioPro POS releases. Changes production only with -ConfirmProduction.

.DESCRIPTION
  Without -ConfirmProduction this is a dry run: it checks prerequisites and prints exactly what it would do.
  With -ConfirmProduction it:
    1. backs up the IIS configuration (appcmd add backup),
    2. creates the releases folder and gives IIS read access to it,
    3. makes sure HTTP_HOST is an allowed rewrite server variable (needed by the /api proxy rule),
    4. (if -AllowedClientIPs is given) restricts the site, and optionally the API site, to those
       addresses plus this server's own addresses, in applicationHost.config. The ACME challenge path
       stays open so certificate renewal keeps working.

  It never touches HTTPS bindings, certificates, DNS, firewall rules, services or databases, and it is
  safe to run again (each step checks the current state first).

.PARAMETER SiteName            IIS site that serves https://biopro.amanstall.com (from the preflight report).
.PARAMETER ApiSiteName         Optional IIS site that serves the API host; gets the same allowlist.
.PARAMETER ReleasesRoot        Folder for versioned releases, e.g. a folder next to the current site folder.
.PARAMETER AllowedClientIPs    Public IPs or CIDR ranges allowed to use the app (offices, your PC, VPN exit).
.PARAMETER ConfirmProduction   Apply the changes. Without it nothing is changed.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$SiteName,
  [string]$ApiSiteName,
  [Parameter(Mandatory)][string]$ReleasesRoot,
  [string[]]$AllowedClientIPs = @(),
  [switch]$ConfirmProduction
)
. (Join-Path $PSScriptRoot 'BioPro.Common.ps1')
Assert-Administrator
Import-IisModule
Assert-SiteExists $SiteName
if ($ApiSiteName) { Assert-SiteExists $ApiSiteName }

function ConvertTo-IpEntry([string]$Value) {
  if ($Value -match '^([0-9a-fA-F:.]+)/(\d{1,3})$') {
    $ip = $Matches[1]; $bits = [int]$Matches[2]
    if ($ip -match ':') { throw "IPv6 ranges are not supported here; give single IPv6 addresses ($Value)." }
    if ($bits -gt 32) { throw "Bad prefix length in $Value" }
    $mask = ([UInt32]::MaxValue -shl (32 - $bits)) -band [UInt32]::MaxValue
    if ($bits -eq 0) { $mask = 0 }
    $b = [BitConverter]::GetBytes([UInt32]$mask); [Array]::Reverse($b)
    return @{ ipAddress = $ip; subnetMask = ([Net.IPAddress]$b).ToString() }
  }
  [void][Net.IPAddress]::Parse($Value)
  @{ ipAddress = $Value; subnetMask = $null }
}

Write-Step 'Prerequisites'
$mods = Get-WebGlobalModule | Select-Object -ExpandProperty Name
$missing = @()
foreach ($m in 'RewriteModule', 'ApplicationRequestRouting') { if ($mods -contains $m) { Write-Ok "$m installed" } else { Write-Bad "$m missing"; $missing += $m } }
$proxyEnabled = (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name enabled).Value
if ($proxyEnabled) { Write-Ok 'ARR proxy enabled' } else { Write-Bad 'ARR proxy is disabled (IIS Manager > server > Application Request Routing Cache > Server Proxy Settings > Enable proxy)'; $missing += 'ARR proxy' }
$wantIp = $AllowedClientIPs.Count -gt 0
if ($wantIp -and -not ($mods -contains 'IpRestrictionModule')) {
  Write-Bad 'IP and Domain Restrictions is not installed. Install it first: Install-WindowsFeature Web-IP-Security'
  $missing += 'Web-IP-Security'
}
if ($missing.Count) { throw "Missing prerequisites: $($missing -join ', '). Nothing was changed." }

$entries = @(); foreach ($v in $AllowedClientIPs) { $entries += ConvertTo-IpEntry $v }
$self = @(Get-ServerAddresses); foreach ($v in $self) { $entries += @{ ipAddress = $v; subnetMask = $null } }

$vars = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables/add' | Select-Object -ExpandProperty name
$needVar = -not ($vars -contains 'HTTP_HOST')

Write-Step 'Plan'
Write-Info "Back up IIS configuration (appcmd add backup)."
Write-Info "Create '$ReleasesRoot' (if missing) and grant IIS_IUSRS + IUSR read/execute."
if ($needVar) { Write-Info 'Add HTTP_HOST to rewrite/allowedServerVariables (server level).' } else { Write-Ok 'HTTP_HOST already allowed; no change.' }
if ($wantIp) {
  foreach ($s in @($SiteName, $ApiSiteName) | Where-Object { $_ }) {
    Write-Info "Site '$s': ipSecurity allowUnlisted=false, denyAction=Forbidden, allow:"
    $entries | ForEach-Object { Write-Info ("    {0} {1}" -f $_.ipAddress, $_.subnetMask) }
    Write-Info "Site '$s/.well-known/acme-challenge': allowUnlisted=true (certificate renewal)."
  }
} else {
  Write-Warn2 'No -AllowedClientIPs: the site stays PUBLIC. B1 (anonymous reads) makes this unsafe for real data.'
}

if (-not $ConfirmProduction) { Write-Host "`nDry run only. Re-run with -ConfirmProduction to apply." -ForegroundColor Yellow; return }

Write-Step 'Applying'
$backup = New-IisConfigBackup 'install'

if (-not (Test-Path $ReleasesRoot)) { New-Item -ItemType Directory -Path $ReleasesRoot | Out-Null; Write-Ok "created $ReleasesRoot" }
& icacls $ReleasesRoot /grant 'IIS_IUSRS:(OI)(CI)RX' 'IUSR:(OI)(CI)RX' /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'icacls failed' }
Write-Ok 'IIS read access granted on releases folder'

if ($needVar) {
  Add-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables' -Name '.' -Value @{ name = 'HTTP_HOST' }
  Write-Ok 'HTTP_HOST allowed'
}

if ($wantIp) {
  foreach ($s in @($SiteName, $ApiSiteName) | Where-Object { $_ }) {
    $f = 'system.webServer/security/ipSecurity'
    foreach ($e in $entries) {
      $existing = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $s -Filter "$f/add[@ipAddress='$($e.ipAddress)']"
      if (-not $existing) {
        $val = @{ ipAddress = $e.ipAddress; allowed = 'true' }
        if ($e.subnetMask) { $val.subnetMask = $e.subnetMask }
        Add-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $s -Filter $f -Name '.' -Value $val
      }
    }
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $s -Filter $f -Name denyAction -Value 'Forbidden'
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $s -Filter $f -Name allowUnlisted -Value $false
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Location "$s/.well-known/acme-challenge" -Filter $f -Name allowUnlisted -Value $true
    $st = Get-IpSecurityState $s
    Write-Ok "Site '$s' restricted: allowUnlisted=$($st.AllowUnlisted), $($st.Entries.Count) allowed entries"
  }
}
Write-Host "`nDone. To undo everything above: appcmd restore backup `"$backup`" (restores the whole IIS configuration)." -ForegroundColor Cyan
