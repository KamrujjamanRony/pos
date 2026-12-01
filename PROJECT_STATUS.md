# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01 (end of session 7, final audit).

| Area | State |
|---|---|
| API coverage | **195 operations** (canonical inventory; every row checked). Applicable 176: **100 % integrated, 170 (96.6 %) verified. Not 100 % complete:** 4 blocked by B9 (uploaded files not served), 2 left open by the user (contact form and forgot-password send e-mail). 19 not applicable, each justified. `API_COVERAGE.md`. |
| Permissions | Grants come only from `userMenu`. Route guard, sidebar, account menu, buttons and Ctrl+K share `mayOpenPath`/`allows`. Session 7: E2E with test users `qa-readonly` and `qa-cashier` (UI and API agree; the API refuses writes outside the grants with 403). Cashiers cannot sell until B10 is fixed. |
| Security | `SECURITY_AUDIT.md`. Frontend: no open high findings. Backend (re-probed session 7): B1 (anonymous reads), B2 (JWT aud/iss), B10 (non-admins see only own rows) still open; B11 answered by the docs. `docs/BACKEND-HANDOVER.md`. |
| Tests | **125** unit/component tests pass (`npx ng test --watch=false`). |
| Build | `npx ng build` passes on Angular **22.3.0** (F8); first load 349.36 kB raw / **89.08 kB** transferred. `npm audit --omit=dev`: 0. `PERFORMANCE_AUDIT.md`. |
| Accessibility | axe-core 4.14.1: **0 violations on all 46 routes, both edit pages and sign-in**, light and dark; 200 % zoom and 400 % reflow pass; screen-reader exposure reviewed (session 6). Left: a real NVDA/JAWS listening pass. `ACCESSIBILITY_AUDIT.md`. |
| Browser verification | Admin and restricted user. Live POS sale BLI26120001 on the dev API: payload, change, discount/overpayment refusals, prints and reprint verified; POS branch bug found and fixed. `FINAL_QA_REPORT.md`. |
| Docs | User guides EN + BN, `docs/DEPLOYMENT.md`, `docs/BACKEND-HANDOVER.md`, audits, `FINAL_QA_REPORT.md`, `RELEASE_READINESS.md`. |
| Git | `main`. `origin/main` = `a704047` (pushed from outside the session). Later commits (`319549c` onward) are **local only**. |
| Production readiness | **Frontend: ready for a test deployment. Real data: no.** API blockers B1, B2, B10. See `RELEASE_READINESS.md`. |

Session 8 (D6): Windows VPS release prepared (`deploy/`, ZIP in `release/`), **not deployed**. B1 confirmed open on
production; the initial release must be IP-restricted. Uploads off (B9), Daily sales "Due" labelled (B4). Waiting
for the user's `VPS-Preflight.ps1` report.

Session 7: B12 confirmed and fixed in the frontend; test users and role E2E; F22 and F23 fixed. **No safe, unblocked
frontend task is left.** Cashier sales are impossible until B10 is fixed (non-admins get 0 items and 0 customers).
Remaining work needs the user or the API owner: approvals (P7.5 e-mail checks,
D6 deploy), backend fixes (B1, B2, B10, B4, B9 in `docs/BACKEND-HANDOVER.md`), and a manual NVDA/JAWS pass.
