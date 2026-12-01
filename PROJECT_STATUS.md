# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01 (end of session 6).

| Area | State |
|---|---|
| API coverage | Every documented module has a UI, including edit for all documents and Ctrl+K lookup with preview, edit and print for all 11 number prefixes. Only gap: upload links (blocked by backend B9). See `API_COVERAGE.md`. |
| Permissions | Grants come only from `userMenu`. Route guard, sidebar, buttons and Ctrl+K share `mayOpenPath`/`allows`. The API enforces writes as well. |
| Security | `SECURITY_AUDIT.md`. Frontend: no open high findings. Backend: B1 (anonymous reads), B2 (JWT aud/iss), B10 (non-admins see only own rows), B11 (`postBy` from client?) in `docs/BACKEND-HANDOVER.md`. |
| Tests | **119** unit/component tests pass (`npx ng test --watch=false`). |
| Build | `npx ng build` passes; first load 344.9 kB raw / **91.28 kB** transferred. `PERFORMANCE_AUDIT.md`. |
| Accessibility | axe-core 4.14.1: **0 violations on all 46 routes, both edit pages and sign-in**, light and dark; 200 % zoom and 400 % reflow pass; screen-reader exposure reviewed (session 6). Left: a real NVDA/JAWS listening pass. `ACCESSIBILITY_AUDIT.md`. |
| Browser verification | Admin and restricted user. Live POS sale BLI26120001 on the dev API: payload, change, discount/overpayment refusals, prints and reprint verified; POS branch bug found and fixed. `FINAL_QA_REPORT.md`. |
| Docs | User guides EN + BN, `docs/DEPLOYMENT.md`, `docs/BACKEND-HANDOVER.md`, audits, `FINAL_QA_REPORT.md`, `RELEASE_READINESS.md`. |
| Git | `main`. `origin/main` = `a9fe631` (end of session 5, pushed before session 6 began). Session-6 commits are **local only**. |
| Production readiness | **Frontend: ready for a test deployment. Real data: no.** API blockers B1, B2, B10. See `RELEASE_READINESS.md`. |

Remaining work needs the user or the API owner: approvals (F8
update, P4.4 test users, D6 deploy), backend answers/fixes (B1, B2, B10, B12, B4 in `docs/BACKEND-HANDOVER.md`;
also B11, B3, B9), and a manual NVDA/JAWS pass.
