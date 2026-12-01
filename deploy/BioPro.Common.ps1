<#
  Shared helpers for the BioPro POS deployment scripts (dot-sourced; runs on Windows PowerShell 5.1).
  Nothing here changes the server on its own.
#>
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$script:AppCmd = Join-Path $env:windir 'system32\inetsrv\appcmd.exe'

function Write-Step([string]$Text)  { Write-Host "`n== $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text)    { Write-Host "  [OK]   $Text" -ForegroundColor Green }
function Write-Warn2([string]$Text) { Write-Host "  [WARN] $Text" -ForegroundColor Yellow }
function Write-Bad([string]$Text)   { Write-Host "  [FAIL] $Text" -ForegroundColor Red }
function Write-Info([string]$Text)  { Write-Host "  $Text" }

function Assert-Administrator {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script from an elevated PowerShell (Run as administrator).'
  }
}

function Import-IisModule {
  Import-Module WebAdministration -ErrorAction Stop
}

function Assert-SiteExists([string]$SiteName) {
  if (-not (Test-Path "IIS:\Sites\$SiteName")) { throw "IIS site '$SiteName' was not found. Use the exact name from VPS-Preflight.ps1." }
}

function Get-SitePhysicalPath([string]$SiteName) {
  [Environment]::ExpandEnvironmentVariables((Get-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath))
}

# All IPv4/IPv6 addresses of this server (so the server can reach its own restricted sites).
function Get-ServerAddresses {
  $list = @('127.0.0.1', '::1')
  $list += Get-NetIPAddress -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike 'fe80*' -and $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -ne '::1' } |
    Select-Object -ExpandProperty IPAddress
  $list | Select-Object -Unique
}

function New-IisConfigBackup([string]$Label) {
  $name = 'biopro-' + $Label + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
  & $script:AppCmd add backup $name | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "appcmd add backup failed ($LASTEXITCODE)." }
  Write-Ok "IIS configuration backup created: $name (restore: appcmd restore backup `"$name`")"
  $name
}

# GET a URL and return status, headers and body. Never throws on HTTP errors.
function Invoke-Probe([string]$Url, [hashtable]$Headers = @{}, [string]$Method = 'GET', [string]$Body = $null) {
  $req = [Net.HttpWebRequest]::Create($Url)
  $req.Method = $Method
  $req.AllowAutoRedirect = $false
  $req.Timeout = 30000
  foreach ($k in $Headers.Keys) {
    if ($k -eq 'Host') { $req.Host = $Headers[$k] } else { $req.Headers[$k] = $Headers[$k] }
  }
  if ($Body) {
    $req.ContentType = 'application/json'
    $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
    $s = $req.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
  }
  try { $res = $req.GetResponse() } catch [Net.WebException] {
    if ($_.Exception.Response) { $res = $_.Exception.Response } else {
      return [pscustomobject]@{ Status = 0; Headers = @{}; Body = $_.Exception.Message }
    }
  }
  $reader = New-Object IO.StreamReader($res.GetResponseStream())
  $text = $reader.ReadToEnd(); $reader.Close()
  $h = @{}; foreach ($k in $res.Headers.AllKeys) { $h[$k] = $res.Headers[$k] }
  $code = [int]$res.StatusCode; $res.Close()
  [pscustomobject]@{ Status = $code; Headers = $h; Body = $text }
}

function Test-ApiHealth([string]$Url, [hashtable]$Headers = @{}) {
  $r = Invoke-Probe $Url $Headers
  $ok = ($r.Status -eq 200 -and $r.Body -match 'API OK' -and $r.Body -match 'Database OK')
  [pscustomobject]@{ Ok = $ok; Status = $r.Status; Body = ($r.Body.Substring(0, [Math]::Min(120, $r.Body.Length))) }
}

function Read-State([string]$ReleasesRoot) {
  $f = Join-Path $ReleasesRoot 'deploy-state.json'
  if (Test-Path $f) { return (Get-Content $f -Raw | ConvertFrom-Json) }
  $null
}

function Write-State([string]$ReleasesRoot, $State) {
  $f = Join-Path $ReleasesRoot 'deploy-state.json'
  $State | ConvertTo-Json -Depth 6 | Set-Content -Path $f -Encoding UTF8
}

function Get-IpSecurityState([string]$SiteName) {
  $f = 'system.webServer/security/ipSecurity'
  $allowUnlisted = (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $SiteName -Filter $f -Name allowUnlisted).Value
  $entries = @(Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Location $SiteName -Filter "$f/add" |
    ForEach-Object { "$($_.ipAddress)/$($_.subnetMask) allowed=$($_.allowed)" })
  [pscustomobject]@{ AllowUnlisted = [bool]$allowUnlisted; Entries = $entries }
}
