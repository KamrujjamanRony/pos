# Project status

**BioPro POS** (Angular 22, zoneless, signals, Tailwind 4): front end for the BioPro POS .NET API.
Updated: 2026-12-01 (end of session 3).

| Area | State |
|---|---|
| API coverage | Every documented module has a UI, including edit for all documents and Ctrl+K lookup with preview, edit and print for all 11 number prefixes. Only gap: upload links (blocked by backend B9). See `API_COVERAGE.md`. |
| Permissions | Grants come only from `userMenu`. The route guard, sidebar, buttons and Ctrl+K share `mayOpenPath`/`allows`. The API enforces writes as well. |
| Security headers | CSP + Permissions-Policy in `public/web.config`, verified on all 46 screens with `scripts/serve-prod.mjs`. |
| Tests | 101 unit/component tests pass (`npx ng test --watch=false`): permissions, transport, token renewal, connection, document lookup, allocations, store, number input, invoice totals (+ POS and invoice-form payloads), route filters. |
| E2E (manual, dev API) | All screens load; CRUD for masters, items, customers, suppliers, employees, cash accounts; edits of all six document types; invoice editors; POS sale; Ctrl+K preview/edit/print; restricted user. |
| Build | `npx ng build` passes; first load 344.6 kB raw / 91.1 kB transferred. No duplicate requests on main screens (P4.5). |
| Accessibility | In-page WCAG AA check (labels, names, contrast incl. gradients, landmarks, h1, focus, skip link, live toasts) on 12 screens + palette + sign-in, both themes: zero findings. Full axe-core run needs approval for the dev dependency. |
| Docs | User guide EN + BN (`docs/USER_GUIDE.*.md`), `docs/DEPLOYMENT.md`, audit `docs/AUDIT-2026-12-01.md`. |
| Git | `biopro` (c2021cf) → `p0-security` (682b1e5) → `p1-completion` (latest). **Nothing pushed.** |
| Production readiness | **Frontend: ready to deploy for testing. Real data: no.** The API must fix B1 (anonymous reads) and B2 (JWT audience) first. |

Remaining work: all unblocked backlog items are done. Left: admin-session browser checks (P4.3 live sale, D4 screenshots), approvals (D5, D6, P4.4, F8, axe/Playwright), backend fixes (B1, B2, B10, B3, B9). See `NEXT_SESSION.md`.
