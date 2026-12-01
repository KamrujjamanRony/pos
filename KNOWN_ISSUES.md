# Known issues

Backend/API limitations (B) need the API owner; frontend items (F) are ours. Full background:
`docs/AUDIT-2026-12-01.md`, `SECURITY_AUDIT.md`, `docs/BACKEND-HANDOVER.md`.

## Backend / API (not fixable in the frontend)

| # | Severity | Issue | Frontend handling |
|---|---|---|---|
| B1 | **Critical** | All read endpoints (`/Search`, `/Ledger`, `/Balance`, `/Report/*`, `/Outstanding`, `/By…No`) work **without a token**, exposing customers, employees (NID, salary), invoices, cash and loans. The docs mark these reads "—" (no auth), so it is the documented design, but still a blocker for real data. Re-probed session 7: still open (`User/Search` alone needs a token). **Session 8: confirmed on PRODUCTION** (`apibiopro.amanstall.com`, also through `biopro.amanstall.com/api`); a fake bearer header still gets data. | None possible in the app. D6: IP allowlist on both sites (`deploy/Install-Deployment.ps1`). Must be fixed in the API. |
| B2 | High | JWT `aud` is the placeholder `https://your-frontend-domain.com`, `iss` is `https://localhost:1001`. | None; backend config. |
| B3 | Medium | `SalesEntry/Search` returns only the caller's own invoices for non-admin users (undocumented); reports and dashboard stay company-wide. | Backlog P2.4: tell non-admins the list is limited to their own invoices. |
| B4 | Medium | `totalDue`/payable never changes after receipts and payments; there is no outstanding-amount endpoint for a whole list. `Report/DailySales` "due" has the same gap (dev data, session 5: report ৳560,000 vs invoice list ৳460,000 after a ৳100,000 receipt). | Worked around in lists: `salesWithSettlements` / `purchasesWithSettlements`. The Daily sales report shows the server figure, labelled "Due (unadjusted)" with a "Not for settlement" note (session 8). |
| B5 | Low | `userMenu` puts `rootaccess` on every top-level menu, granted or not. | Ignored by `permissions.ts`. |
| B6 | Low | No pagination or server-side sorting on any `Search`. | Client-side sort and paging. |
| B7 | Low | Postman and docs disagree in small ways (baseUrl port, `Menu/Search ?Search=`, User get-by-id is POST, ContactMail auth). | Follows the docs and the live dev API. |
| B8 | Low | Returns aren't set against specific invoices: outstanding ignores them, ledger includes them. | Documented. |
| B10 | High | Non-admin tokens get **only rows they posted** (`postBy` = their user name) from every table with a `postBy` column: items, customers, suppliers, item/customer openings, customer prices, sales (B3). Explicit `postBy`/`id` filters are overridden. Anonymous calls get every row. Tables without `postBy` (stock, branches, lookups) are unaffected. Evidence: session-5 probe, `docs/BACKEND-HANDOVER.md`. | POS shows "No items to sell" with an explanation for non-admins (instead of "Nothing matches that search"). Needs the API owner. Session 7: confirmed with `qa-cashier`: the POS has nothing to sell, so cashier accounts cannot work until the API changes. |
| B11 | Low | Write bodies carry `postBy`. **Answered by the docs (§19):** the server stamps it from the token and ignores the body value. Not write-tested. | Frontend sends the signed-in user name; no real-name fallback (S8). |
| B12 | Low | **Confirmed session 7:** `POST /SalesEntry` with `customerId: null` → 400 `VALIDATION_ERROR` "The request field is required." (the probe body had no lines, so nothing could be saved). The old "Walk-in customer" default could never post. | **Fixed in the frontend (s7):** POS and invoice form require a customer ("Choose a customer", focus to the picker, no request); guides say to register one "Walk-in" customer. Optional API: a clearer error. |
| B9 | Medium | Uploaded files (gallery, employee photo, NID, documents) are not served: `/uploads/…`, `/p/uploads/…` all 404 (sessions 3–5). Session 7: no stored file exists to re-test (gallery empty, the employee has none); uploading one needs approval. | Image links can't be built or verified (backlog P2.1, blocked). Session 8: uploads off in the production build (`features.uploads`). |

## Frontend

| # | Severity | Issue | Status |
|---|---|---|---|
| F5 | Low | Image addresses use the bare stored file name; the docs say `{apiBaseUrl}/uploads/{file}` without saying whether the base includes `/p`. | Blocked by B9 (P2.1): not guessed. |
| F6 | Low | A sales/purchase return recorded without an invoice (possible through the API only) can't be edited in the UI; the user gets a clear message to delete and re-record it. | Accepted. |
| F8 | Medium | `@angular/router` 22.1.x had 3 high advisories (SSR-only) and the CLI pulled `zod` < 4.6.6. | **Fixed** (session 7, user's OK): Angular 22.3.0; `npm audit --omit=dev` 0. Full tree: 3 left in test tooling only (`vitest`/`@vitest/mocker` < 4.1.12 moderate, `undici` high); `npm audit fix` would clear them, not run (outside the approved scope). |
| F9 | Low | The top bar called every user without a role in the token "Administrator". | **Fixed** (session 3): "Super admin" from the `IsSuperAdmin` claim, else "User". Label only; access comes from `userMenu`. |
| F15 | Low | Settings → Connection names the build's configured API (`production → apibiopro…`) even when a local test server proxies `/api` to the dev API. | Documented in both guides; label only. |
| F16 | Low | **Cancel** (or the sidebar) on the new-invoice/new-purchase form discarded entered lines without asking. | **Fixed** (`confirmLeave`, `ca13e16`). Edit forms keep the saved original. |
| F17 | Info | The POS receipt shows received = payable; the cash actually handed over and the change are shown only before completing (the API does not store them). | Accepted; reprints could not show them anyway. |
| F23 | Low | Account menu showed **Workspace settings** / **Users & access** to users without access (the guard sent them back), and non-admins could not reach **Sign out of all devices**. | **Fixed** (session 7, P7.7). |
| F22 | Low | Invoice/purchase line tables scrolled ~50 px sideways at exactly 1280 px with the sidebar open. | **Fixed** (session 7, P7.9): 0 px. |
| F7 | Info | Courier-board `edit` gating not observed with real cards (the restricted test user sees no invoices because of B3). | Same `can` mechanism as elsewhere. |

## Resolved

- Session 6 (`626ba74`): **F18** field errors/hints not linked to their inputs (screen readers heard only
  "invalid"); **F19** in-app navigation and POS add-to-cart were silent for screen readers; **F20** editor-table
  number boxes squeezed (Rate "3200" shown as "320"); **F21** "1 lines"/"1 units" wording; loading bar flagged by
  axe `region`. Sign-in: empty submit now focuses the first invalid field.

- F1 Super Admin shortcut, F2 POS open to view-only users, F3 no CSP, F4 courier moves ungated: fixed in P0 (`682b1e5`).
- Six document types had no edit screen: fixed in P1.
- Session 5 (admin live check): **F13 POS always sold from the first branch listed** (alphabetical: Chattogram); BLI26120001 and the older BLI26110003 went there. Fixed: Branch picker remembered per workstation (`db6011f`). **F14** "Change to return −0.00" on exact payment, fixed. Accessibility sweep of all 46 routes: 4 more fixes (`ce74734`).
- Session 5: F10 sign-in `returnUrl` accepted `//host` (fixed, `safeReturnUrl`); F11 `postBy` fell back to
  a real user name with no session (fixed); F12 sessions saved before F9 kept the "Administrator" label
  (fixed on restore); F13 accessibility: label-in-name on the logo link and account button, 20 px
  combobox clear button, Ctrl+K contrast and focus return (fixed, `ACCESSIBILITY_AUDIT.md`).
