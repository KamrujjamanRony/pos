# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01.

| Area | State |
|---|---|
| API coverage | Every documented module has a UI. Exceptions: health check (P2.3), `SaveAll` (P2.2), and upload links (blocked by B9). See `API_COVERAGE.md`. |
| Permissions | Menu grants from `userMenu` only; route guard, sidebar, buttons and Ctrl+K share `mayOpenPath`/`allows`; the API enforces writes too. |
| Security headers | CSP + Permissions-Policy in `public/web.config` (checked with `scripts/serve-prod.mjs`). |
| Tests | 53 unit tests passing (`npx ng test --watch=false`). |
| Build | `npx ng build` passes; first load 342.8 kB raw / 90.8 kB transferred. |
| Environments | dev: `ng serve` → `/api` → `http://localhost:1005/p`; prod build: IIS proxies `/api` → `https://apibiopro.amanstall.com/p`. |
| Git | Branches `biopro` (c2021cf baseline) → `p0-security` (682b1e5) → `p1-completion` (P1). **Nothing pushed.** |
| Production readiness | **Not ready.** The API must fix B1 (anonymous reads) and B2 (JWT audience) first; docs D1–D3 still to write. |

Phase: P1 done → P2 next (see `TASK_BACKLOG.md`).
