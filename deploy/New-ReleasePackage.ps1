<#
.SYNOPSIS
  Build the BioPro POS frontend release ZIP on the developer PC (not on the VPS).

.DESCRIPTION
  Requires a clean git working tree. Runs the unit tests and the production build, stages
  site\ (the Angular build) plus the deployment scripts and docs, writes SHA256SUMS.txt and
  RELEASE-MANIFEST.md, refuses to package anything that looks like a secret, and writes
  release\<version>.zip and release\<version>.zip.sha256.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File deploy\New-ReleasePackage.ps1
#>
[CmdletBinding()]
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo

$dirty = git status --porcelain
if ($dirty) { throw "Working tree is not clean; commit first so the release maps to one commit.`n$dirty" }
$commit = (git rev-parse HEAD).Trim()
$short = (git rev-parse --short HEAD).Trim()
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$version = 'biopro-pos-web-' + (Get-Date -Format 'yyyyMMdd') + '-' + $short

if (-not $SkipTests) {
  cmd /c "npx ng test --watch=false 2>&1" | Tee-Object -Variable testOut | Out-Null
  if ($LASTEXITCODE -ne 0) { $testOut | Select-Object -Last 30; throw 'Unit tests failed.' }
  $testLine = ($testOut | Select-String 'Tests\s+\S*\s*\d+ passed' | Select-Object -Last 1).Line -replace '\x1b\[[0-9;]*m', ''
} else { $testLine = 'skipped (-SkipTests)' }
cmd /c "npx ng build 2>&1" | Tee-Object -Variable buildOut | Out-Null
if ($LASTEXITCODE -ne 0) { $buildOut | Select-Object -Last 30; throw 'Production build failed.' }
$sizeLine = (($buildOut | Select-String 'Initial total').Line -replace '\x1b\[[0-9;]*m', '').Trim()

$out = Join-Path $repo 'release'
$stage = Join-Path $out $version
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $stage 'site'), (Join-Path $stage 'deploy\iis') -Force | Out-Null

Copy-Item -Path (Join-Path $repo 'dist\pos-biopro\browser\*') -Destination (Join-Path $stage 'site') -Recurse
Remove-Item (Join-Path $stage 'site\__axe.min.js') -ErrorAction SilentlyContinue   # test-only scanner, never shipped
foreach ($f in 'BioPro.Common.ps1', 'VPS-Preflight.ps1', 'Install-Deployment.ps1', 'Deploy-Release.ps1', 'Rollback-Release.ps1', 'RDP-DEPLOYMENT-GUIDE.md', 'ENVIRONMENT-CHECKLIST.md') {
  Copy-Item (Join-Path $PSScriptRoot $f) (Join-Path $stage 'deploy')
}
Copy-Item (Join-Path $PSScriptRoot 'iis\web.config.template') (Join-Path $stage 'deploy\iis')
Copy-Item (Join-Path $repo 'RELEASE_READINESS.md') (Join-Path $stage 'RELEASE-READINESS.md')

# Secret / unwanted file gate.
$banned = Get-ChildItem $stage -Recurse -File | Where-Object {
  $_.Name -match '(?i)(^\.env|\.pfx$|\.p12$|\.key$|\.pem$|\.bak$|\.mdf$|\.ldf$|appsettings.*\.json$|\.local\.json$|\.map$|^__axe)'
}
if ($banned) { throw "Refusing to package: $($banned.FullName -join ', ')" }
$hits = Get-ChildItem $stage -Recurse -File | Select-String -Pattern '(?i)((Server|Data Source)=[^;"]+;[^"]*(Password|Pwd)=|BEGIN (RSA |EC )?PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}|"Secret"\s*:\s*"[^"]{8,})' -List
if ($hits) { throw "Possible secret in: $($hits.Path -join ', ')" }

# Release gate: uploads stay off in production until B9 is fixed (unit tests run with the development environment).
if ((Get-Content (Join-Path $repo 'src\environments\environment.ts') -Raw) -notmatch 'features:\s*\{\s*uploads:\s*false\s*\}') {
  throw 'src\environments\environment.ts must keep features: { uploads: false } for this release (B9).'
}

# The template must keep the same CSP as the tested build.
$csp = { param($p) ([regex]::Match((Get-Content $p -Raw), 'Content-Security-Policy" value="([^"]+)"')).Groups[1].Value }
if ((& $csp (Join-Path $repo 'public\web.config')) -ne (& $csp (Join-Path $PSScriptRoot 'iis\web.config.template'))) { throw 'CSP in web.config.template differs from public\web.config.' }

$files = Get-ChildItem $stage -Recurse -File | Sort-Object FullName
$sums = foreach ($f in $files) {
  $rel = $f.FullName.Substring($stage.Length + 1) -replace '\\', '/'
  '{0}  {1}' -f (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLower(), $rel
}
[IO.File]::WriteAllLines((Join-Path $stage 'SHA256SUMS.txt'), $sums)

$siteFiles = @($files | Where-Object { $_.FullName -like (Join-Path $stage 'site\*') })
$bundle = [regex]::Match((Get-Content (Join-Path $stage 'site\index.html') -Raw), 'main-[A-Za-z0-9]+\.js').Value
$manifest = @"
# Release manifest: $version

| Field | Value |
|---|---|
| Version | ``$version`` |
| Built | $(Get-Date -Format 'yyyy-MM-dd HH:mm zzz') on $env:COMPUTERNAME |
| Git | ``$branch`` @ ``$commit`` (clean tree) |
| Angular | $((Get-Content (Join-Path $repo 'node_modules\@angular\core\package.json') -Raw | ConvertFrom-Json).version) |
| Tests | $testLine |
| Build | $sizeLine |
| Entry bundle | ``$bundle`` |
| Site files | $($siteFiles.Count) ($([Math]::Round((($siteFiles | Measure-Object Length -Sum).Sum) / 1KB)) KB) |
| API prefix | browser ``/api/*`` -> IIS ARR -> ``{BackendOrigin}/p/*`` |
| Feature flags | uploads **off** (B9); Daily sales "Due" labelled unadjusted (B4) |

Contents: ``site/`` (copy target), ``deploy/`` (scripts, ``iis/web.config.template``, guides),
``RELEASE-READINESS.md``, ``SHA256SUMS.txt``. No secrets, ``.env``, ``appsettings``, certificates, source maps
or database backups (checked by ``New-ReleasePackage.ps1``). The ZIP hash is in ``$version.zip.sha256``.

Not included on purpose: the API (owned by the backend owner; see ``deploy/RDP-DEPLOYMENT-GUIDE.md`` §7).
"@
[IO.File]::WriteAllText((Join-Path $stage 'RELEASE-MANIFEST.md'), $manifest, (New-Object Text.UTF8Encoding($false)))

$zip = Join-Path $out "$version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal
$zipHash = (Get-FileHash $zip -Algorithm SHA256).Hash
Set-Content -Path "$zip.sha256" -Value "$zipHash  $version.zip" -Encoding ASCII
Copy-Item (Join-Path $stage 'RELEASE-MANIFEST.md') (Join-Path $out "$version.MANIFEST.md")
Write-Host "Release: $zip`nSHA-256: $zipHash`nFiles: $($files.Count + 2) (site $($siteFiles.Count))" -ForegroundColor Green
