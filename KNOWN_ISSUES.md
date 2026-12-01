# Known issues

Backend/API limitations (B) need the API owner; frontend items (F) are ours. Full background:
`docs/AUDIT-2026-12-01.md`.

## Backend / API (not fixable in the frontend)

| # | Severity | Issue | Frontend handling |
|---|---|---|---|
| B1 | **Critical** | All read endpoints (`/Search`, `/Ledger`, `/Balance`, `/Report/*`, `/Outstanding`, `/By…No`) work **without a token**, exposing customers, employees (NID, salary), invoices, cash and loans. | None possible. Must be fixed in the API before production. |
| B2 | High | JWT `aud` is the placeholder `https://your-frontend-domain.com`, `iss` is `https://localhost:1001`. | None; backend config. |
| B3 | Medium | `SalesEntry/Search` returns only the caller's own invoices for non-admin users (undocumented); reports and dashboard stay company-wide. | Backlog P2.4: tell non-admins the list is limited to their own invoices. |
| B4 | Medium | `totalDue`/payable never changes after receipts and payments; there is no outstanding-amount endpoint for a whole list. | Worked around: `salesWithSettlements` / `purchasesWithSettlements`. |
| B5 | Low | `userMenu` puts `rootaccess` on every top-level menu, granted or not. | Ignored by `permissions.ts`. |
| B6 | Low | No pagination or server-side sorting on any `Search`. | Client-side sort and paging. |
| B7 | Low | Postman and docs disagree in small ways (baseUrl port, `Menu/Search ?Search=`, User get-by-id is POST, ContactMail auth). | Follows the docs and the live dev API. |
| B8 | Low | Returns aren't set against specific invoices: outstanding ignores them, ledger includes them. | Documented. |
| B10 | High | `ItemRegistration/Search` and `CustomerRegistration/Search` return **no rows** for a non-admin token (devtest01, 2026-12-01) but all rows anonymously; `Stock/Search` is unaffected. A non-admin cashier therefore sees an empty POS catalogue and customer list. | None possible; same family as B3. Needs the API owner. |
| B9 | Medium | Uploaded files (gallery, employee photo, NID, documents) are not served: `/uploads/…`, `/p/uploads/…` all 404. | Image links can't be built or verified (backlog P2.1, blocked). |

## Frontend

| # | Severity | Issue | Status |
|---|---|---|---|
| F5 | Low | Image addresses use the bare stored file name; the docs say `{apiBaseUrl}/uploads/{file}`. | Blocked by B9 (P2.1). |
| F6 | Low | A sales/purchase return recorded without an invoice (possible through the API only) can't be edited in the UI; the user gets a clear message to delete and re-record it. | Accepted. |
| F8 | Medium | `npm audit` (2026-12-01): `@angular/router` 22.1.x has 3 high advisories (GHSA-ff3f-86qr-9cv3, GHSA-62vg-58rm-qff7, GHSA-57xq-rjx2-v5xh). All are **SSR-only**; this app is client-rendered, so they can't be exploited here. Also `zod` <4.6.6 via `@angular/cli` (build tooling, not shipped). | Upgrade Angular to ≥ 22.2.1 (`ng update @angular/core @angular/cli`). Needs the user's OK (dependency change + network install). |
| F9 | Low | The top bar called every user without a role in the token "Administrator". | **Fixed** (session 3): "Super admin" from the `IsSuperAdmin` claim, else "User". Label only; access comes from `userMenu`. |
| F7 | Info | Courier-board `edit` gating not observed with real cards (the restricted test user sees no invoices because of B3). | Same `can` mechanism as elsewhere. |

## Resolved

- F1 Super Admin shortcut, F2 POS open to view-only users, F3 no CSP, F4 courier moves ungated: fixed in P0 (`682b1e5`).
- Six document types had no edit screen: fixed in P1.
