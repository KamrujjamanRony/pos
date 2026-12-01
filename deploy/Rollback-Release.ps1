<#
.SYNOPSIS
  Roll the BioPro POS site back to the previous release. Changes production only with -ConfirmProduction.

.DESCRIPTION
  Switches the IIS site's physical path back to the previous release folder recorded by
  Deploy-Release.ps1 (or to -ToPath). Optionally restores a whole IIS configuration backup
  (-RestoreIisBackup <name>), which also reverts any other IIS change made after that backup:
  use it only when the IIS configuration itself must go back.
  Does not touch certificates, DNS, firewall, the API or the database.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$SiteName,
  [Parameter(Mandatory)][string]$ReleasesRoot,
  [Parameter(Mandatory)][string]$Domain,
  [string]$ToPath,
  [string]$RestoreIisBackup,
  [switch]$ConfirmProduction
)
. (Join-Path $PSScriptRoot 'BioPro.Common.ps1')
Assert-Administrator
Import-IisModule
Assert-SiteExists $SiteName

$current = Get-SitePhysicalPath $SiteName
$state = Read-State $ReleasesRoot
if (-not $ToPath) {
  if (-not $state -or -not $state.previous) { throw "No previous release recorded in $ReleasesRoot\deploy-state.json; give -ToPath." }
  $ToPath = $state.previous
}
if (-not (Test-Path (Join-Path $ToPath 'index.html'))) { throw "$ToPath has no index.html; refusing to switch." }

Write-Step 'Plan'
Write-Info "Site:          $SiteName"
Write-Info "Current path:  $current"
Write-Info "Roll back to:  $ToPath"
if ($RestoreIisBackup) {
  if (-not (Test-Path (Join-Path "$env:windir\system32\inetsrv\backup" $RestoreIisBackup))) { throw "IIS backup '$RestoreIisBackup' not found." }
  Write-Warn2 "Also restore IIS configuration backup '$RestoreIisBackup' (reverts ALL IIS changes since it was taken)."
}
if (-not $ConfirmProduction) { Write-Host "`nDry run only. Re-run with -ConfirmProduction to roll back." -ForegroundColor Yellow; return }

Write-Step 'Rolling back'
if ($RestoreIisBackup) {
  & $script:AppCmd restore backup $RestoreIisBackup | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "appcmd restore backup failed ($LASTEXITCODE)" }
  Write-Ok "IIS configuration restored from $RestoreIisBackup"
}
Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $ToPath
Write-Ok "site path switched to $ToPath"
$history = @(); if ($state -and $state.history) { $history = @($state.history) }
$history += [pscustomobject]@{ at = (Get-Date).ToString('s'); from = $current; to = $ToPath; rollback = $true }
Write-State $ReleasesRoot ([pscustomobject]@{ site = $SiteName; live = $ToPath; previous = $current; history = $history })

Write-Step 'Checks'
Start-Sleep -Seconds 2
$landing = Invoke-Probe "https://$Domain/"
if ($landing.Status -eq 200) { Write-Ok "/ -> 200" } else { Write-Bad "/ -> $($landing.Status)" }
$api = Test-ApiHealth "https://$Domain/api/T"
if ($api.Ok) { Write-Ok '/api/T -> API OK, Database OK' } else { Write-Bad "/api/T -> $($api.Status) $($api.Body)" }
Write-Host "`nRolled back to $ToPath. The release folder $current was left in place." -ForegroundColor Green
