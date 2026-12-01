# Environment and configuration checklist (names only, never values)

## Frontend (this release)

The Angular build has **no runtime environment variables and no secrets**. Everything it needs is fixed at build
time (`src/environments/environment.ts`: `apiBaseUrl: "/api"`, `features.uploads: false`) or rendered into
`web.config` by `Deploy-Release.ps1`:

| Setting | Where | Value source |
|---|---|---|
| `{{BACKEND_ORIGIN}}` | `web.config` proxy rule | `-BackendOrigin`, from the preflight report |
| `{{BACKEND_HOST}}` | `web.config` `HTTP_HOST` server variable | `-BackendHostHeader` (default: host of the origin) |
| IP allowlist | `applicationHost.config`, per site | `Install-Deployment.ps1 -AllowedClientIPs` |
| Print letterhead | each browser (Settings screen) | entered by staff after go-live |

## API (owned by the backend owner; ASP.NET Core, .NET 10, `Project1.dll`)

Configuration keys found in the API's `appsettings.json` (ASP.NET Core also reads them as environment variables
with `__` in place of `:`). Values live only on the server.

| Key / variable | Secret? | Needed state for go-live |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | no | `Production` (set in the API's `web.config`) |
| `ConnectionStrings:ConnectionString` | **yes** | points at the existing database; never printed |
| `JWT:Secret` | **yes** | long random value, unique to this API |
| `JWT:ValidIssuer` | no | the API's public origin, e.g. `https://apibiopro.amanstall.com` (B2: today a `localhost` placeholder) |
| `JWT:ValidAudience` | no | `https://biopro.amanstall.com` (B2: today `https://your-frontend-domain.com`) |
| `JWT:AccessTokenMinutes` | no | 15 (docs default; observed on the live API) |
| `JWT:RefreshTokenDays` | no | 7 (observed on the live API, 2026-10-14) |
| `Cors:AllowedOrigins` | no | `https://biopro.amanstall.com` only (the app calls same-origin `/api`, so CORS is not needed by it) |
| `AllowedHosts` | no | the API host names |
| `Logging:LogLevel:*` | no | `Warning` or `Information` |
| SMTP settings for `ContactMail` / forgot-password | **yes** | not used in this release (P7.5 left open) |
| Rate limiting (`AspNetCoreRateLimit` is shipped) | no | ask the backend owner for its key names |

Changing `JWT:ValidIssuer`/`ValidAudience` invalidates tokens issued before the change: everybody signs in again.
**Restarting or redeploying the API runs `DbInitializer`, which applies pending EF migrations automatically**
(API docs, "Database"). Take and verify a database backup before any API restart or redeploy.

## Never in the release ZIP

`.env*`, `appsettings*.json`, `*.pfx`/`*.p12`/`*.key`/`*.pem`, `*.bak`/`*.mdf`/`*.ldf`, `*.local.json`, source maps,
tokens. `New-ReleasePackage.ps1` refuses to package any of them.
