<#
.SYNOPSIS
  READ-ONLY inspection of the Windows VPS for the BioPro POS deployment.

.DESCRIPTION
  Changes nothing: no IIS, service, firewall, file, DNS or database writes. It reads IIS, ARR, URL Rewrite,
  sites, bindings, certificates, listening ports, runtimes, firewall rules and (optionally) SQL Server
  backup history, and writes a report to the console and to a text file.

  Secrets are never printed: connection strings show only server and database names, JWT secrets and
  passwords are reported as present/absent. Server IP addresses DO appear: remove them before sharing
  the report outside your team if you prefer.

.PARAMETER Domain
  Public site name. Default: biopro.amanstall.com
.PARAMETER ApiDomain
  Public API host the current site forwards to. Default: apibiopro.amanstall.com
.PARAMETER CheckSql
  Also run read-only queries (Windows authentication) against the SQL Server found in the API's
  connection string: last full backup and EF migration history. Off by default.
.PARAMETER OutFile
  Report file. Default: %TEMP%\biopro-preflight-<time>.txt

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\VPS-Preflight.ps1 -CheckSql
#>
[CmdletBinding()]
param(
  [string]$Domain = 'biopro.amanstall.com',
  [string]$ApiDomain = 'apibiopro.amanstall.com',
  [switch]$CheckSql,
  [string]$OutFile = (Join-Path $env:TEMP ("biopro-preflight-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt'))
)
. (Join-Path $PSScriptRoot 'BioPro.Common.ps1')
$ErrorActionPreference = 'Continue'
Start-Transcript -Path $OutFile -Force | Out-Null

function Section($t) { Write-Step $t }
function Try-Run([scriptblock]$b) { try { & $b } catch { Write-Warn2 $_.Exception.Message } }

Section 'Host'
Try-Run {
  $os = Get-CimInstance Win32_OperatingSystem
  Write-Info "OS: $($os.Caption) $($os.Version) build $($os.BuildNumber)"
  Write-Info "Machine: $env:COMPUTERNAME  Uptime since: $($os.LastBootUpTime)"
  Write-Info "PowerShell: $($PSVersionTable.PSVersion)"
  $isAdmin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  Write-Info "Elevated: $isAdmin  (IIS details need an elevated shell)"
  if (-not $isAdmin) { Write-Warn2 'NOT elevated: IIS, certificate and service sections will be incomplete. Re-run as administrator.' }
  Get-PSDrive -PSProvider FileSystem | ForEach-Object { Write-Info ("Drive {0}: free {1:N1} GB" -f $_.Name, ($_.Free / 1GB)) }
}

Section 'IIS and modules'
Try-Run {
  $v = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\InetStp' -ErrorAction Stop
  Write-Info "IIS version: $($v.MajorVersion).$($v.MinorVersion)"
  Import-IisModule
  $mods = Get-WebGlobalModule | Select-Object -ExpandProperty Name
  foreach ($m in 'RewriteModule', 'ApplicationRequestRouting', 'AspNetCoreModuleV2', 'IpRestrictionModule', 'DynamicIpRestrictionModule') {
    if ($mods -contains $m) { Write-Ok "module $m installed" } else { Write-Warn2 "module $m NOT installed" }
  }
  if (Get-Command Get-WindowsFeature -ErrorAction SilentlyContinue) {
    Get-WindowsFeature Web-IP-Security, Web-Url-Auth, Web-Http-Redirect, Web-Asp-Net45 | ForEach-Object { Write-Info "feature $($_.Name): $($_.InstallState)" }
  }
  $p = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -ErrorAction Stop
  Write-Info "ARR proxy enabled: $($p.enabled)  timeout: $($p.timeout)  preserveHostHeader: $($p.preserveHostHeader)  reverseRewriteHostInResponseHeaders: $($p.reverseRewriteHostInResponseHeaders)"
  $c = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/diskCache' -ErrorAction SilentlyContinue
  if ($c) { Write-Info "ARR disk cache enabled: $($c.enabled)" }
  $vars = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables/add' | Select-Object -ExpandProperty name
  Write-Info "rewrite allowedServerVariables (server level): $($vars -join ', ')"
  $ipLock = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/security/ipSecurity' -ErrorAction SilentlyContinue
  if ($ipLock) { Write-Info "ipSecurity server default allowUnlisted: $($ipLock.allowUnlisted)" }
}

Section 'IIS sites, bindings, physical paths, app pools'
Try-Run {
  Get-ChildItem IIS:\Sites | ForEach-Object {
    $s = $_
    Write-Info ("Site '{0}' id={1} state={2} pool={3}" -f $s.Name, $s.id, $s.State, $s.applicationPool)
    Write-Info ("   path: {0}" -f [Environment]::ExpandEnvironmentVariables($s.physicalPath))
    foreach ($b in $s.Bindings.Collection) { Write-Info ("   binding: {0} {1} sslFlags={2}" -f $b.protocol, $b.bindingInformation, $b.sslFlags) }
    Get-ChildItem "IIS:\Sites\$($s.Name)" | Where-Object { $_.NodeType -eq 'application' } | ForEach-Object {
      Write-Info ("   app: /{0} -> {1} pool={2}" -f $_.Name, $_.PhysicalPath, $_.applicationPool)
    }
    try {
      $ip = Get-IpSecurityState $s.Name
      Write-Info ("   ipSecurity: allowUnlisted={0} entries={1}" -f $ip.AllowUnlisted, $ip.Entries.Count)
    } catch { }
    $wc = Join-Path ([Environment]::ExpandEnvironmentVariables($s.physicalPath)) 'web.config'
    if (Test-Path $wc) {
      $x = [xml](Get-Content $wc -Raw)
      $rules = $x.SelectNodes('//rewrite/rules/rule')
      foreach ($r in $rules) { Write-Info ("   rewrite rule '{0}': match '{1}' -> {2} {3}" -f $r.name, $r.match.url, $r.action.type, $r.action.url) }
      $anc = $x.SelectSingleNode('//aspNetCore')
      if ($anc) { Write-Info ("   ASP.NET Core: processPath={0} arguments={1} hostingModel={2} stdoutLog={3}" -f $anc.processPath, $anc.arguments, $anc.hostingModel, $anc.stdoutLogEnabled) }
      $idx = Join-Path ([Environment]::ExpandEnvironmentVariables($s.physicalPath)) 'index.html'
      if (Test-Path $idx) {
        $m = [regex]::Match((Get-Content $idx -Raw), 'main-[A-Za-z0-9]+\.js')
        Write-Info ("   index.html present, bundle {0}, modified {1}" -f $m.Value, (Get-Item $idx).LastWriteTime)
      }
    }
  }
  Get-ChildItem IIS:\AppPools | ForEach-Object {
    Write-Info ("Pool '{0}' state={1} clr='{2}' identity={3}" -f $_.Name, $_.State, $_.managedRuntimeVersion, $_.processModel.identityType)
  }
}

Section 'HTTPS certificate bindings (no private keys are read)'
Try-Run {
  Get-ChildItem IIS:\SslBindings -ErrorAction Stop | ForEach-Object {
    $thumb = $_.Thumbprint
    $cert = Get-ChildItem "Cert:\LocalMachine\$($_.Store)\$thumb" -ErrorAction SilentlyContinue
    Write-Info ("SSL {0}:{1} host='{2}' store={3} thumb={4} subject={5} notAfter={6}" -f $_.IPAddress, $_.Port, $_.Host, $_.Store, $thumb, $cert.Subject, $cert.NotAfter)
  }
  Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -match 'win-acme|wacs|certify|letsencrypt|acme' } |
    ForEach-Object { Write-Info "certificate renewal task: $($_.TaskPath)$($_.TaskName) state=$($_.State)" }
}

Section 'DNS and public reachability (read-only requests)'
Try-Run {
  foreach ($h in $Domain, $ApiDomain) {
    $a = (Resolve-DnsName $h -Type A -ErrorAction SilentlyContinue | Where-Object { $_.Type -eq 'A' } | Select-Object -ExpandProperty IPAddress) -join ', '
    Write-Info "$h resolves to: $a"
  }
  Write-Info ("Server addresses: " + ((Get-ServerAddresses) -join ', '))
  $r = Invoke-Probe "https://$Domain/"
  Write-Info "GET https://$Domain/ -> $($r.Status)  server=$($r.Headers['Server'])  HSTS=$([bool]$r.Headers['Strict-Transport-Security'])"
  $h1 = Test-ApiHealth "https://$Domain/api/T"; Write-Info "GET https://$Domain/api/T -> $($h1.Status) $($h1.Body)"
  $h2 = Test-ApiHealth "https://$ApiDomain/p/T"; Write-Info "GET https://$ApiDomain/p/T -> $($h2.Status) $($h2.Body)"
  $anon = Invoke-Probe "https://$ApiDomain/p/Branch/Search" @{} 'POST' '{}'
  $exposed = ($anon.Status -eq 200 -and $anon.Body -match '"success"\s*:\s*true')
  Write-Info "B1 probe (anonymous POST /p/Branch/Search, body not shown): status=$($anon.Status) anonymousReadAllowed=$exposed"
}

Section 'Listening TCP ports (process names)'
Try-Run {
  Get-NetTCPConnection -State Listen | Sort-Object LocalPort -Unique | ForEach-Object {
    $pn = (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName
    Write-Info ("{0,-15} {1,6}  pid={2} {3}" -f $_.LocalAddress, $_.LocalPort, $_.OwningProcess, $pn)
  }
}

Section 'Services and processes related to the API'
Try-Run {
  Get-CimInstance Win32_Service | Where-Object { $_.PathName -match 'dotnet|Project1|kestrel|nssm|biopro|pos' -or $_.Name -match 'biopro|pos|kestrel|MSSQL|SQLAgent|W3SVC|WAS' } |
    ForEach-Object { Write-Info ("service {0} state={1} start={2} path={3}" -f $_.Name, $_.State, $_.StartMode, ($_.PathName -replace '(?i)(password|pwd)=\S+', '$1=<redacted>')) }
  Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'dotnet|Project1|w3wp' } |
    ForEach-Object { Write-Info ("process {0} pid={1} cmd={2}" -f $_.Name, $_.ProcessId, ($_.CommandLine -replace '(?i)(password|pwd)=\S+', '$1=<redacted>')) }
}

Section 'Runtimes'
Try-Run {
  if (Get-Command dotnet -ErrorAction SilentlyContinue) { dotnet --list-runtimes | ForEach-Object { Write-Info $_ } } else { Write-Warn2 'dotnet not on PATH' }
  Get-ChildItem 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Updates\.NET' -ErrorAction SilentlyContinue | ForEach-Object { Write-Info "installed: $($_.PSChildName)" }
  if (Get-Command node -ErrorAction SilentlyContinue) { Write-Info "node $(node --version)" }
}

Section 'API configuration (key names and non-secret values only)'
Try-Run {
  Get-ChildItem IIS:\Sites | ForEach-Object {
    $root = [Environment]::ExpandEnvironmentVariables($_.physicalPath)
    $app = Join-Path $root 'appsettings.json'
    if (-not (Test-Path $app)) { return }
    Write-Info "Site '$($_.Name)': $app"
    $raw = Get-Content $app -Raw
    $clean = ($raw -split "`n" | ForEach-Object { $_ -replace '^\s*//.*$', '' -replace '\s//[^"]*$', '' }) -join "`n"
    try { $j = $clean | ConvertFrom-Json } catch { Write-Warn2 'appsettings.json could not be parsed (comments?); key report skipped'; return }
    $cs = $j.ConnectionStrings.ConnectionString
    if ($cs) {
      $parts = @{}; foreach ($kv in ($cs -split ';')) { $p = $kv -split '=', 2; if ($p.Count -eq 2) { $parts[$p[0].Trim().ToLower()] = $p[1].Trim() } }
      $server = @($parts['server'], $parts['data source'], $parts['addr']) | Where-Object { $_ } | Select-Object -First 1
      $db = @($parts['database'], $parts['initial catalog']) | Where-Object { $_ } | Select-Object -First 1
      $auth = if ($parts['integrated security'] -or $parts['trusted_connection']) { 'Windows' } else { 'SQL login (credentials redacted)' }
      Write-Info "   DB server: $server  database: $db  auth: $auth"
      $script:SqlServer = $server; $script:SqlDb = $db
    }
    Write-Info "   JWT ValidIssuer: $($j.JWT.ValidIssuer)"
    Write-Info "   JWT ValidAudience: $($j.JWT.ValidAudience)"
    Write-Info "   JWT Secret present: $([bool]$j.JWT.Secret)  AccessTokenMinutes: $($j.JWT.AccessTokenMinutes)  RefreshTokenDays: $($j.JWT.RefreshTokenDays)"
    Write-Info "   Cors AllowedOrigins: $(@($j.Cors.AllowedOrigins) -join ', ')"
    Write-Info "   AllowedHosts: $($j.AllowedHosts)"
    $placeholder = ($j.JWT.ValidAudience -match 'your-frontend-domain' -or $j.JWT.ValidIssuer -match 'localhost')
    Write-Info "   B2 placeholder issuer/audience detected: $placeholder"
    Write-Info "   top-level keys: $(($j.PSObject.Properties.Name) -join ', ')"
    Get-ChildItem $root -Filter 'appsettings.*.json' | ForEach-Object { Write-Info "   also: $($_.Name)" }
    $up = Join-Path $root 'wwwroot\uploads'
    if (Test-Path $up) { Write-Info ("   wwwroot\uploads: {0} files" -f (Get-ChildItem $up -File -Recurse | Measure-Object).Count) }
  }
}

Section 'Firewall: inbound allow rules on web/API/SQL ports'
Try-Run {
  Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow -ErrorAction Stop | ForEach-Object {
    $pf = $_ | Get-NetFirewallPortFilter
    $af = $_ | Get-NetFirewallAddressFilter
    if ($pf.LocalPort -match '^(80|443|1433|1434|3389|5000|5001|1005|1001|8080|Any)$') {
      Write-Info ("{0} | {1} port={2} remote={3} profile={4}" -f $_.DisplayName, $pf.Protocol, ($pf.LocalPort -join ','), ($af.RemoteAddress -join ','), $_.Profile)
    }
  }
}

Section 'IIS logs'
Try-Run {
  $l = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.applicationHost/sites/siteDefaults/logFile'
  Write-Info "log dir: $($l.directory)  period: $($l.period)  format: $($l.logFormat)"
  Write-Info ("IIS backups: " + ((Get-ChildItem "$env:windir\system32\inetsrv\backup" -Directory -ErrorAction SilentlyContinue | Select-Object -Last 5 -ExpandProperty Name) -join ', '))
}

if ($CheckSql) {
  Section 'SQL Server (read-only, Windows authentication)'
  Try-Run {
    if (-not $script:SqlServer -or -not $script:SqlDb) { Write-Warn2 'No connection string found; skipped.'; return }
    if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) { Write-Warn2 'sqlcmd not installed; skipped.'; return }
    $q1 = "SET NOCOUNT ON; SELECT TOP 3 CONVERT(varchar(19),backup_finish_date,120), type, CAST(backup_size/1048576 AS int), physical_device_name FROM msdb.dbo.backupset b JOIN msdb.dbo.backupmediafamily f ON b.media_set_id=f.media_set_id WHERE database_name=N'$($script:SqlDb)' ORDER BY backup_finish_date DESC"
    Write-Info 'Last backups (finish, type D=full I=diff L=log, MB, file):'
    sqlcmd -S $script:SqlServer -E -h -1 -W -s ' | ' -Q $q1 | ForEach-Object { Write-Info "   $_" }
    $q2 = "SET NOCOUNT ON; SELECT COUNT(*), MAX(MigrationId) FROM [$($script:SqlDb)].dbo.__EFMigrationsHistory"
    Write-Info 'EF migrations applied (count | latest):'
    sqlcmd -S $script:SqlServer -E -h -1 -W -s ' | ' -Q $q2 | ForEach-Object { Write-Info "   $_" }
    $q3 = "SET NOCOUNT ON; SELECT recovery_model_desc FROM sys.databases WHERE name=N'$($script:SqlDb)'"
    sqlcmd -S $script:SqlServer -E -h -1 -W -Q $q3 | ForEach-Object { Write-Info "   recovery model: $_" }
  }
}

Stop-Transcript | Out-Null
Write-Host "`nReport written to $OutFile (nothing was changed). Review it, remove anything you consider sensitive, and share it." -ForegroundColor Cyan
