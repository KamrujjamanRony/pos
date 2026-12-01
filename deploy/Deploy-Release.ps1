<#
.SYNOPSIS
  Deploy a BioPro POS frontend release to IIS. Changes production only with -ConfirmProduction.

.DESCRIPTION
  Blue/green by folder: the release is unpacked into <ReleasesRoot>\<version>, its web.config is
  rendered from iis\web.config.template, and then the IIS site's physical path is switched to it.
  The previous folder is left untouched, so rollback is one path switch (Rollback-Release.ps1).

  Gates (any failure stops before production is touched):
    - release ZIP matches the SHA-256 you give (from RELEASE-MANIFEST.md / the .sha256 file),
    - every file matches the release's SHA256SUMS.txt,
    - the backend answers {BackendOrigin}/p/T with "API OK" and "Database OK",
    - the site has an IP allowlist (allowUnlisted=false) unless -AllowPublicAccess is given.
  After the switch it checks the live site; if a check fails it switches back automatically.

  Does not touch HTTPS bindings, certificates, DNS, firewall, the API, its service or the database.

.EXAMPLE
  .\Deploy-Release.ps1 -ReleaseZip C:\deploy\biopro-pos-web-20261201-abc1234.zip -ZipSha256 <hash> `
    -SiteName "<site>" -ReleasesRoot "<folder>" -Domain biopro.amanstall.com `
    -BackendOrigin https://apibiopro.amanstall.com                 # dry run
  ... same ... -ConfirmProduction                                   # deploy
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$ReleaseZip,
  [Parameter(Mandatory)][string]$ZipSha256,
  [Parameter(Mandatory)][string]$SiteName,
  [Parameter(Mandatory)][string]$ReleasesRoot,
  [Parameter(Mandatory)][string]$Domain,
  [Parameter(Mandatory)][ValidatePattern('^https?://[^/]+$')][string]$BackendOrigin,
  [string]$BackendHostHeader,
  [switch]$AllowPublicAccess,
  [switch]$ConfirmProduction
)
. (Join-Path $PSScriptRoot 'BioPro.Common.ps1')
Assert-Administrator
Import-IisModule
Assert-SiteExists $SiteName
if (-not $BackendHostHeader) { $BackendHostHeader = ([Uri]$BackendOrigin).Authority }

Write-Step 'Release package'
if (-not (Test-Path $ReleaseZip)) { throw "Not found: $ReleaseZip" }
$actual = (Get-FileHash $ReleaseZip -Algorithm SHA256).Hash
if ($actual -ne $ZipSha256.ToUpper()) { throw "ZIP hash mismatch. Expected $ZipSha256, got $actual. Re-copy the file." }
Write-Ok "ZIP SHA-256 verified"
$version = [IO.Path]::GetFileNameWithoutExtension($ReleaseZip)
$target = Join-Path $ReleasesRoot $version
$staging = Join-Path $env:TEMP ("$version-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
Expand-Archive -Path $ReleaseZip -DestinationPath $staging -Force
$site = Join-Path $staging 'site'
$sums = Join-Path $staging 'SHA256SUMS.txt'
if (-not (Test-Path (Join-Path $site 'index.html')) -or -not (Test-Path $sums)) { throw 'Package layout is wrong (site\index.html or SHA256SUMS.txt missing).' }
$bad = 0; $count = 0
foreach ($line in Get-Content $sums) {
  if ($line -notmatch '^([0-9a-fA-F]{64})  (.+)$') { continue }
  $count++
  $p = Join-Path $staging ($Matches[2] -replace '/', '\')
  if (-not (Test-Path $p) -or (Get-FileHash $p -Algorithm SHA256).Hash -ne $Matches[1].ToUpper()) { $bad++; Write-Bad "checksum: $($Matches[2])" }
}
if ($bad) { throw "$bad file(s) failed the checksum. Nothing was changed." }
Write-Ok "$count files match SHA256SUMS.txt"
$template = Join-Path $staging 'deploy\iis\web.config.template'
if (-not (Test-Path $template)) { throw 'web.config.template missing from the package.' }

Write-Step 'Backend health'
$h = Test-ApiHealth "$BackendOrigin/p/T" @{ Host = $BackendHostHeader }
if (-not $h.Ok) { throw "Backend check failed: $BackendOrigin/p/T (Host $BackendHostHeader) -> $($h.Status) $($h.Body). Nothing was changed." }
Write-Ok "Backend $BackendOrigin/p/T -> API OK, Database OK"

Write-Step 'Access control gate'
$ip = Get-IpSecurityState $SiteName
if ($ip.AllowUnlisted) {
  if (-not $AllowPublicAccess) { throw "Site '$SiteName' is open to every IP. Run Install-Deployment.ps1 -AllowedClientIPs ... first (B1/B2/B10 open), or pass -AllowPublicAccess once the API owner has fixed them." }
  Write-Warn2 'Site is PUBLIC (-AllowPublicAccess given).'
} else { Write-Ok "Site restricted to $($ip.Entries.Count) allowed address entries" }

$current = Get-SitePhysicalPath $SiteName
Write-Step 'Plan'
Write-Info "Site:            $SiteName"
Write-Info "Current path:    $current  (kept unchanged for rollback)"
Write-Info "New path:        $target"
Write-Info "API proxy:       https://$Domain/api/* -> $BackendOrigin/p/*  (Host: $BackendHostHeader)"
if ($current -eq $target) { Write-Warn2 'This release is already live; nothing to switch.'; Remove-Item $staging -Recurse -Force; return }
if (-not $ConfirmProduction) { Remove-Item $staging -Recurse -Force; Write-Host "`nDry run only. Re-run with -ConfirmProduction to deploy." -ForegroundColor Yellow; return }

Write-Step 'Deploying'
$backup = New-IisConfigBackup 'deploy'
if (Test-Path $target) {
  $same = (Get-FileHash (Join-Path $target 'index.html')).Hash -eq (Get-FileHash (Join-Path $site 'index.html')).Hash
  if (-not $same) { throw "$target exists with different content. Remove or rename it first." }
  Write-Ok "$target already unpacked; reusing"
} else {
  New-Item -ItemType Directory -Path $target | Out-Null
  Copy-Item -Path (Join-Path $site '*') -Destination $target -Recurse
  Write-Ok "unpacked to $target"
}
$xml = (Get-Content $template -Raw).Replace('{{BACKEND_ORIGIN}}', $BackendOrigin).Replace('{{BACKEND_HOST}}', $BackendHostHeader)
if ($xml -match '\{\{') { throw 'Unfilled token left in web.config.' }
[void][xml]$xml
[IO.File]::WriteAllText((Join-Path $target 'web.config'), $xml, (New-Object Text.UTF8Encoding($false)))
Write-Ok 'web.config rendered'

$state = Read-State $ReleasesRoot
$history = @(); if ($state -and $state.history) { $history = @($state.history) }
$history += [pscustomobject]@{ at = (Get-Date).ToString('s'); from = $current; to = $target; iisBackup = $backup; version = $version }
Write-State $ReleasesRoot ([pscustomobject]@{ site = $SiteName; live = $target; previous = $current; history = $history })

Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $target
Write-Ok "site path switched to $target"
Remove-Item $staging -Recurse -Force

Write-Step 'Post-deploy checks'
Start-Sleep -Seconds 2
$fail = @()
$landing = Invoke-Probe "https://$Domain/"
$bundle = [regex]::Match((Get-Content (Join-Path $target 'index.html') -Raw), 'main-[A-Za-z0-9]+\.js').Value
if ($landing.Status -eq 200 -and $landing.Body -match [regex]::Escape($bundle)) { Write-Ok "/ serves this release ($bundle)" } else { $fail += "/ -> $($landing.Status), expected $bundle" }
if ($landing.Headers['Content-Security-Policy']) { Write-Ok 'CSP header present' } else { $fail += 'CSP header missing' }
$deep = Invoke-Probe "https://$Domain/sales/invoices"
if ($deep.Status -eq 200 -and $deep.Body -match '<app-root') { Write-Ok 'deep link falls back to index.html' } else { $fail += "deep link -> $($deep.Status)" }
$api = Test-ApiHealth "https://$Domain/api/T"
if ($api.Ok) { Write-Ok '/api/T -> API OK, Database OK' } else { $fail += "/api/T -> $($api.Status) $($api.Body)" }
$unauth = Invoke-Probe "https://$Domain/api/Authentication/refresh-token" @{} 'POST' '{}'
if ($unauth.Status -ge 400 -and $unauth.Status -lt 500) { Write-Ok "API errors pass through ($($unauth.Status))" } else { Write-Warn2 "refresh-token with empty body -> $($unauth.Status)" }

if ($fail.Count) {
  $fail | ForEach-Object { Write-Bad $_ }
  Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $current
  Write-State $ReleasesRoot ([pscustomobject]@{ site = $SiteName; live = $current; previous = $target; history = $history })
  throw "Post-deploy checks failed; the site was switched back to $current."
}
Write-Host "`nRelease $version is live. Previous release: $current. IIS backup: $backup" -ForegroundColor Green
