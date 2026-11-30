# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01 (end of session 1).

| Area | State |
|---|---|
| API coverage | Every documented module has a UI, including edit for all documents and Ctrl+K lookup with preview, edit and print for all 11 number prefixes. Only gap: upload links (blocked by backend B9). See `API_COVERAGE.md`. |
| Permissions | Grants come only from `userMenu`. The route guard, sidebar, buttons and Ctrl+K share `mayOpenPath`/`allows`. The API enforces writes as well. |
| Security headers | CSP + Permissions-Policy in `public/web.config`, verified on all 46 screens with `scripts/serve-prod.mjs`. |
| Tests | 60 unit tests pass (`npx ng test --watch=false`): permissions, transport, document lookup, allocations, store, number input. |
| E2E (manual, dev API) | All screens load; CRUD for masters, items, customers, suppliers, employees, cash accounts; edits of all six document types; invoice editors; POS sale; Ctrl+K preview/edit/print; restricted user. |
| Build | `npx ng build` passes; first load 342.8 kB raw / 90.8 kB transferred. |
| Docs | User guide EN + BN (`docs/USER_GUIDE.*.md`), `docs/DEPLOYMENT.md`, audit `docs/AUDIT-2026-12-01.md`. |
| Git | `biopro` (c2021cf) → `p0-security` (682b1e5) → `p1-completion` (latest). **Nothing pushed.** |
| Production readiness | **Frontend: ready to deploy for testing. Real data: no.** The API must fix B1 (anonymous reads) and B2 (JWT audience) first. |

Remaining work: see `TASK_BACKLOG.md` (P2.3b, P3.1–P3.4, P4.2b, P4.3, P4.5, D4) and blocked items.
