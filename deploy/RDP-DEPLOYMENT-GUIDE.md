# BioPro POS: RDP deployment guide (Windows VPS, IIS + ARR)

Who does what: Claude prepared the release on the developer PC and **has no access to the VPS**. Every VPS step below
is run by you over Remote Desktop. Steps marked **CHANGES PRODUCTION** run only after you approve them; every such
script is a dry run unless you add `-ConfirmProduction`.

## 0. What is already known (from the developer PC, 2026-12-01, public checks only)

| Fact | Value | How it was verified |
|---|---|---|
| Site | `https://biopro.amanstall.com` | DNS A record, HTTPS GET |
| API | `https://apibiopro.amanstall.com` (prefix `/p`, e.g. `/p/T` health) | DNS, `GET /p/T` → `API OK`, `Database OK` |
| Same VPS | both names resolve to the same IPv4 address | `nslookup` |
| Web server | IIS 10.0; HTTP → HTTPS 301 already in place | response headers |
| Certificates | Let's Encrypt, `CN=biopro.amanstall.com` and `CN=apibiopro.amanstall.com`, both valid to 2027-02-27 | TLS handshake |
| Live frontend today | an **older** build of this app (`main-DOE25GYZ.js`) already public, `/api` proxied through ARR | `index.html`, `X-Powered-By: ARR/3.0` |
| API runtime | ASP.NET Core, .NET 10 (`Project1.dll`); the public API answers with `Server: Kestrel` | headers; local copy of the API build |
| API route prefix | `/p/...` comes from the controllers (`[Route("p/[controller]")]`), not from an IIS sub-application | API docs |
| **B1 on production** | **open: anonymous `POST /p/CustomerRegistration/Search` and `/p/Employee/Search` return rows** from the public internet, both direct and through `biopro.amanstall.com/api` | anonymous probe (row counts only; no data printed) |

Unknown until you run the preflight (do not guess): IIS site names, physical paths, app pool identities, how the
API is hosted (IIS in-process / out-of-process / separate Kestrel service) and its local port, ARR proxy settings,
IP-restriction module, firewall rules, SQL Server instance, database name and backup state.

## 1. Copy the release to the VPS

From the developer PC, copy these to one folder on the VPS (example: `C:\deploy\biopro`; any folder works):

- `release\<version>.zip` and `release\<version>.zip.sha256`
- `deploy\` (the same scripts are also inside the ZIP)

On the VPS, in an **elevated** PowerShell (Run as administrator):

```powershell
cd C:\deploy\biopro
Get-ChildItem -Recurse | Unblock-File
Get-FileHash .\<version>.zip -Algorithm SHA256
Get-Content .\<version>.zip.sha256
```

Expected: the two hashes are identical. If not, copy the ZIP again.

## 2. Read-only preflight (safe; changes nothing)

```powershell
Expand-Archive .\<version>.zip -DestinationPath .\pkg -Force
powershell -ExecutionPolicy Bypass -File .\pkg\deploy\VPS-Preflight.ps1 -CheckSql
```

`-CheckSql` runs three read-only queries with your Windows login (last backups, applied EF migrations, recovery
model); leave it off if you prefer. Expected: sections `Host`, `IIS and modules`, `IIS sites…`, `HTTPS certificate
bindings`, `DNS…`, `Listening TCP ports`, `Services…`, `Runtimes`, `API configuration`, `Firewall`, `IIS logs`,
and the last line `Report written to …\biopro-preflight-<time>.txt (nothing was changed)`.

The report prints no passwords, connection strings or JWT secrets. It does print server IPs, paths, host names and
the JWT issuer/audience (not secret). **Send me the report**; remove anything you consider sensitive first.

From it I will fill in, and show you before any change:
1. server and domain, 2. IIS site name and HTTPS binding, 3. frontend physical path, 4. API hosting model, service
and local port, 5. API prefix and the exact rewrite rule, 6. backup state, plus the allowlist you want.

## 3. Database safety (before any API restart or redeploy; not needed for the frontend deploy itself)

The frontend deploy does **not** touch the API or the database. But the API applies pending EF migrations
automatically when it starts (`DbInitializer`), so before anyone restarts or redeploys the API, take and verify a
copy-only backup (SQL Server Management Studio, or as an administrator of the instance):

```sql
BACKUP DATABASE [<database>] TO DISK = N'<backup folder>\<database>-pre-d6.bak' WITH COPY_ONLY, CHECKSUM, INIT;
RESTORE VERIFYONLY FROM DISK = N'<backup folder>\<database>-pre-d6.bak' WITH CHECKSUM;
```

Expected: `BACKUP DATABASE successfully processed …` and `The backup set on file 1 is valid.` Keep the `.bak` on the
server or in your private backup storage; never put it in a release ZIP or a Git repository. Restore (only in an
emergency, after approval): `RESTORE DATABASE [<database>] FROM DISK = N'…' WITH REPLACE` after stopping the API.
Records that must stay unchanged: invoice BLI26120001 and customer "QA TEST CUSTOMER (session 5)" (both in the dev
database; nothing in this release writes to any database).

## 4. One-time preparation (CHANGES PRODUCTION after approval)

Install the IP restriction feature if the preflight says `IpRestrictionModule NOT installed`:

```powershell
Install-WindowsFeature Web-IP-Security
```

Dry run first, then the same command with `-ConfirmProduction`:

```powershell
.\pkg\deploy\Install-Deployment.ps1 -SiteName "<frontend site>" -ApiSiteName "<API site>" `
  -ReleasesRoot "<folder for releases>" -AllowedClientIPs "<office IP>","<your IP>"
```

Expected (dry run): `[OK] RewriteModule installed`, `[OK] ApplicationRequestRouting installed`,
`[OK] ARR proxy enabled`, a `Plan` listing the allowlist, then `Dry run only.` With `-ConfirmProduction`:
`IIS configuration backup created: biopro-install-<time>`, `Site '<name>' restricted: allowUnlisted=False …`.
The `/.well-known/acme-challenge` path stays open so Let's Encrypt renewal keeps working. The server's own
addresses are always allowed (so the site can reach the API and the scripts can self-test).

Undo: `appcmd restore backup "biopro-install-<time>"` (`%windir%\system32\inetsrv\appcmd.exe`).

## 5. Deploy the release (CHANGES PRODUCTION after approval)

```powershell
$zip  = "C:\deploy\biopro\<version>.zip"
$hash = (Get-Content "$zip.sha256").Split(' ')[0]
.\pkg\deploy\Deploy-Release.ps1 -ReleaseZip $zip -ZipSha256 $hash -SiteName "<frontend site>" `
  -ReleasesRoot "<folder for releases>" -Domain biopro.amanstall.com -BackendOrigin "<origin from preflight>"
```

`-BackendOrigin` is `https://apibiopro.amanstall.com` (the route that works today) until the preflight shows a
loopback binding or port for the API; then `http://127.0.0.1:<port>` with `-BackendHostHeader apibiopro.amanstall.com`
if the API site needs its host name. Expected (dry run): `[OK] ZIP SHA-256 verified`, `[OK] <n> files match
SHA256SUMS.txt`, `[OK] Backend … API OK, Database OK`, `[OK] Site restricted …`, a `Plan`, `Dry run only.`
Then add `-ConfirmProduction`. Expected: `IIS configuration backup created`, `unpacked to …`, `web.config rendered`,
`site path switched`, then `[OK] / serves this release (main-….js)`, `[OK] CSP header present`, `[OK] deep link
falls back to index.html`, `[OK] /api/T -> API OK, Database OK`, `Release … is live.` If any post-check fails the
script switches the site back by itself and says so.

The old site folder is not modified or deleted; it is the first rollback target.

## 6. Smoke test (from an allowed PC, read-only)

1. `https://biopro.amanstall.com` loads the sign-in page; from a non-allowed network it returns **403**.
2. Sign in as an administrator. **Settings → Connection** shows API and database OK.
3. Dashboard figures load; Ctrl+K finds a known invoice number; open one invoice and print preview (do not save).
4. **Reports → Daily sales** shows the amber "Not for settlement" note and "Due (unadjusted)".
5. **Admin → Image gallery** and **People → Employees**: no upload controls, note "File uploads are turned off".
6. F12 → Console: no CSP errors; Network: `/api/...` responses carry `Cache-Control: no-store`.
7. Response headers on `/`: `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`.
8. Sign out. Do **not** create, edit or delete records during the smoke test.

## 7. Rollback (CHANGES PRODUCTION after approval)

```powershell
.\pkg\deploy\Rollback-Release.ps1 -SiteName "<frontend site>" -ReleasesRoot "<folder for releases>" `
  -Domain biopro.amanstall.com                    # dry run, then add -ConfirmProduction
```

It switches the site back to the previous folder recorded in `<ReleasesRoot>\deploy-state.json` (or `-ToPath`).
To also undo IIS configuration changes: `-RestoreIisBackup "biopro-deploy-<time>"` (restores the whole IIS
configuration as it was at that backup). Expected: `site path switched to …`, `[OK] / -> 200`,
`[OK] /api/T -> API OK, Database OK`.

## 8. The API (not part of this release)

Do not replace or restart the API for this release. Owner actions, each after a verified database backup (§3):

- **B1**: require a token on every read (`[Authorize]` + menu `view` permission). Until then the API host must
  not be public: `Install-Deployment.ps1 -ApiSiteName` applies the same allowlist to it, if it is an IIS site. If
  the preflight shows a separate Kestrel process listening on a public address, it must listen on `127.0.0.1`
  only, or the firewall must block that port from outside (firewall change needs your approval).
- **B2**: set `JWT:ValidIssuer` / `JWT:ValidAudience` (see `ENVIRONMENT-CHECKLIST.md`); restart the API; all users
  sign in again.
- **B10, B4, B9**: code fixes; acceptance tests in `docs/BACKEND-HANDOVER.md`.

## 9. Logs

- IIS: the directory in the preflight (`IIS logs` section), daily files. Keep 30 days; delete older files with a
  scheduled task only after you agree (e.g. `Get-ChildItem <logdir> -Recurse -Filter *.log | Where-Object
  LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item`). The frontend writes no logs of its own.
- API: `stdoutLogEnabled` is `false` in its `web.config`; its own logging is the owner's.
- Deploy history: `<ReleasesRoot>\deploy-state.json`; IIS config backups: `%windir%\system32\inetsrv\backup`.
