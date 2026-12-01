# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01 (end of session 5).

| Area | State |
|---|---|
| API coverage | Every documented module has a UI, including edit for all documents and Ctrl+K lookup with preview, edit and print for all 11 number prefixes. Only gap: upload links (blocked by backend B9). See `API_COVERAGE.md`. |
| Permissions | Grants come only from `userMenu`. Route guard, sidebar, buttons and Ctrl+K share `mayOpenPath`/`allows`. The API enforces writes as well. |
| Security | `SECURITY_AUDIT.md`. Frontend: no open high findings. Backend: B1 (anonymous reads), B2 (JWT aud/iss), B10 (non-admins see only own rows), B11 (`postBy` from client?) in `docs/BACKEND-HANDOVER.md`. |
| Tests | **111** unit/component tests pass (`npx ng test --watch=false`). |
| Build | `npx ng build` passes; first load 344.6 kB raw / **91.16 kB** transferred. `PERFORMANCE_AUDIT.md`. |
| Accessibility | axe-core 4.14.1: 0 violations on every screen the restricted test user can open, light and dark. `ACCESSIBILITY_AUDIT.md`. |
| Browser verification | Restricted user only (devtest01). Live POS sale and admin-only screens need an admin sign-in by the user. |
| Docs | User guides EN + BN, `docs/DEPLOYMENT.md`, `docs/BACKEND-HANDOVER.md`, audits, `FINAL_QA_REPORT.md`, `RELEASE_READINESS.md`. |
| Git | `main`. Pushed through `cee828f` (session 4, approved). Session-5 commits are **local only**. |
| Production readiness | **Frontend: ready for a test deployment. Real data: no.** API blockers B1, B2, B10. See `RELEASE_READINESS.md`. |

Remaining work needs the user or the API owner: admin sign-in (P4.3 live sale, D4 screenshots, axe on
admin screens), approvals (F8 update, P4.4 test users, D6 deploy), backend fixes (B1, B2, B10, B11, B3, B9).
