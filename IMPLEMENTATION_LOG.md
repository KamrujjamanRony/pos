# Implementation log

Newest first. Each entry: what changed, where, and how it was verified.

## 2026-12-01 · Session 7 (part 4): F8 Angular update
- User's OK ("Run F8 update"); backend fixes deferred by the user. Branch `f8-angular-update`.
  `npx ng update @angular/core@22 @angular/cli@22` → 22.3.0 (package.json, package-lock.json only; no code changes).
- Tests 125/125; build 349.36 kB raw / 89.08 kB transferred; `npm audit --omit=dev` 0. Full tree 3 (test tooling).
- Browser (CSP build, admin, write guard): 46 routes in dark and light, axe 0, h1 on each, no console errors, no writes;
  Ctrl+K → BLI26120001 preview → Edit form with its line and customer; left without saving.

## 2026-12-01 · Session 7 (part 3): final audit
- Matrix check by script: 195 rows, 195 unique; each has a status, every non-E row a page, every E/D/F row a reason
  (one terse D note expanded). Fresh anonymous read-only probe at 10:59 UTC (no sign-in, since that stores a refresh
  token; no writes): B1 open (employee NID/salary readable), B4 open (report due 560,000 vs outstanding 460,000), B9
  not re-testable (no stored file; the docs' URL base is ambiguous). Kept records unchanged.
- `docs/BACKEND-HANDOVER.md` rewritten: B1, B2, B10, B4, B9 each with endpoints, expected (docs), actual,
  reproduction, evidence, impact, required fix, acceptance criteria; B10 section names the exact POS data a cashier
  lacks (items, customers).
- F22 fixed in `sales-form.ts` / `purchase-form.ts` (padding, "No." header with sr-only "Line number", item min
  width). Browser at 1280/1024/768 px: no sideways scroll, values fit, axe 0. Tests 125/125, build OK.

## 2026-12-01 · Session 7 (part 2): test users and role E2E
- With the user's OK, created `qa-readonly` (view on every screen except Admin) and `qa-cashier` (Sales Entry,
  Sales Return, Customer Registration, Receipt: view + create; Branch, Item Registration, Cash In Hand: view) through
  `/admin/users` as admin. Passwords chosen for the test, stored only in the git-ignored
  `.claude/dev-test-users.local.json`; probes read that file and print status codes only.
- Role E2E (browser on 127.0.0.1:4400 so the admin session stayed, plus an API probe): see `FINAL_QA_REPORT.md`.
  UI and server agree for both roles. B10 confirmed to block cashiers (empty POS).
- Fixed F23: `layout/topbar.ts` account menu shows Settings / Users only when `mayOpenPath` allows, and offers
  "Sign out of all devices" to every non-guest; `auth.confirmLogoutAll()` shared with Settings. `auth.spec.ts` (3).
  Verified in the browser (read-only and admin) and by running logout-all for qa-readonly (refresh tokens → 401).
- Coverage: A 170 / D 4 / E 19 / F 2 (96.6 % of applicable). Tests 125/125, build OK.

## 2026-12-01 · Session 7: API coverage audit, B12
- Canonical inventory: `scripts/api-inventory.cjs` reads the Postman collection (210 requests → 195 unique
  operations) and writes the per-operation matrix in `API_COVERAGE.md`. The docs' endpoint tables list the same
  set. Every operation traced to its `posApi`/`api` call and screen: A 169, D 4, E 19, F 3, B 0, C 0.
- Read-only probes on the dev API (counts and status codes only; nothing printed from the credential file): B1, B2,
  B4, B10 reproduce; writes refused without a token (401) or grant (403); a guest token cannot write.
- **B12 confirmed:** `customerId: null` → 400 "The request field is required." (the probe body had no lines, so it
  could not save). Fix: `CUSTOMER_REQUIRED` in `core/lib/invoice-totals.ts`; POS `checkout()` and invoice form
  `save()` refuse without a customer, toast + focus to the picker; placeholder "Choose a customer"; invoice field
  marked required with a hint. Guides EN/BN. Tests: 3 new in `invoice-totals.wiring.spec.ts` (posting tests now
  choose a customer) → 122/122.
- Browser (production build on 4400, admin, page `fetch` guard blocking writes): POS and new invoice both refuse
  with "Choose a customer", focus the picker, 0 write requests; axe 0 on the invoice form with the toast shown.
- Kept records re-checked: BLI26120001 (QA TEST CUSTOMER (session 5), ৳5,760, Chattogram, 1 line) and customer id 3.

## 2026-12-01 · Session 6: screenshot cleanup
- All 13 screenshots retaken on the final build at 1280×800 (saved 800×500). Display-only substitutions
  before each capture: admin name → "Demo Admin"/"DA", production API address → `api.example.com`. A page
  `fetch` guard blocked every write; the receipt dialog was produced by answering Complete sale with the stored
  BLI26120001 record (no request left the browser). Draft invoice discarded; theme and POS branch preferences
  restored. Both kept records confirmed present; still 4 invoices.
- Found while capturing: the content area (`<main>`) scrolled sideways in four places; the earlier reflow
  check had measured the document. Fixed in `319549c`: `minmax(0,1fr)` grid columns (sales/purchase forms,
  menus, cash book, expense report), `relative` table wrappers, `.route-enter` fill `backwards` (POS cart
  sheet), POS "1 unit". Number-box minimums split: amounts 5.5 rem, quantities 3.5 rem.
- Re-verified: 46 routes at 1280, 640 and 320 px measuring `<main>` (0 overflow, nothing off-screen), axe 0
  light + dark at 1280 on all routes, tests 119/119, build OK.
- Guides: note that pictures show "Demo Admin" and `api.example.com`; all image links verified.

## 2026-12-01 · Session 6: remaining frontend verification
- Git verified at `a9fe631` (clean, `main`). Tests 116/116 and build passed before any change.
- **Sign-in re-scan** without signing the admin out: `/login` opened on `127.0.0.1:4400` (separate storage
  origin). axe 0 violations light + dark, before and after an empty submit. Found: errors not linked to their
  fields (`aria-invalid` with no reason) and focus left on the button.
- `shared/ui/primitives.ts` `UiField`: the error/hint gets id `{for}-message` and is added to the control's
  `aria-describedby` (other ids kept). Affects every `ui-field` (27 files). `primitives.spec.ts` (2 tests).
- `features/auth/login.ts`: an empty submit focuses the first field to fix. Browser-checked; no request sent.
- **Screen-reader review** (no NVDA/JAWS on this machine; accessibility tree and live regions inspected):
  polite page-name announcement after in-app navigation (`layout/shell.ts`); POS add-to-cart announcement
  (`pos-terminal.ts`, `pos-terminal.a11y.spec.ts`); top loading bar now `aria-hidden` (axe `region` when caught
  mid-request).
- **Zoom/reflow:** all 46 routes at 640×450 (200 % of 1280×900) and 320×256 (400 %): no horizontal page
  scroll, no control off-screen. Sign-in the same.
- **Editor tables** (`styles.css`): numeric `ctl-sm` inputs in table cells get `min-width: 6.5rem`; the sales
  invoice Rate box was 40 px wide and showed 3200 as "320". Edit invoice / edit purchase: nothing clipped, axe 0.
- Wording: "1 line" (sales and purchase lists), "1 unit" (dashboard best sellers).
- Screenshots and both guides reviewed; guide step 4.2 corrected (the cart is on screen at ≥ 1280 px;
  **Review & pay** only on smaller screens). `docs/BACKEND-HANDOVER.md` consolidated (B1, B2, B10, B4, B12
  with acceptance tests).
- Final: tests 119/119; build 91.28 kB transferred; axe 0 on all 46 routes + both edit pages, light + dark.
  Code commit `626ba74`.

## 2026-12-01 · Session 5, pass 2 (admin signed in by the user)
- Environment confirmed: preview server proxies `/api` to `localhost:1005` (local IIS, local SQL `db-POS`, demo data).
  Removed a plain-text dev password from Claude's memory notes (not in the repo).
- Live POS sale BLI26120001 (test customer created for it): figures, payload, response, stock, prints and reprint
  verified (`FINAL_QA_REPORT.md`). Test data left in place pending the user's OK.
- `features/pos/pos-terminal.ts`: Branch picker (`POS_BRANCH_KEY`), branch in the receipt dialog, `-0` change fix.
  Tests in `invoice-totals.wiring.spec.ts` (+3). `db6011f`.
- axe sweep of all 46 routes, light + dark; fixes in `pos-terminal.ts`, `courier-board.ts`, `staff-sales.ts`,
  `employees.ts` (`ce74734`).
- 13 screenshots in `docs/screenshots/`; guides EN/BN: branch step, worked example, screenshots, B4 note, Connection note.
- Docs: KNOWN_ISSUES (B4 detail, B12, F13–F17), BACKEND-HANDOVER (B12, B4), PERFORMANCE (idle traffic),
  ACCESSIBILITY, FINAL_QA_REPORT, RELEASE_READINESS, backlog P5.2–P5.7.
- `layout/leave-guard.ts` (`confirmLeave`) on new invoice/purchase: "Discard this draft?" (F16); "1 item" wording. `ca13e16`.
- Verified: tests 116/116, build 91.24 kB, browser.

## 2026-12-01 · Session 5 (branch `main`, local commits only)
- **B10 investigated** (`docs/BACKEND-HANDOVER.md`): HTTP probe, counts only. Non-admin tokens get only rows
  with their own `postBy` from items, customers, suppliers, openings, customer prices and sales; explicit
  filters are overridden; anonymous calls see all; tables without `postBy` are unaffected. Backend issue; open.
- `features/pos/pos-terminal.ts`: "No items to sell" empty state (non-admin wording explains B10). Test
  `pos-terminal.empty.spec.ts`. Browser: shown for devtest01.
- `core/lib/session.ts`: `withCurrentRoleLabel` relabels pre-F9 "Administrator" sessions; `currentUserName`
  no longer falls back to a real name. Tests `session.spec.ts`. Browser: top bar shows "User".
- `features/auth/login.ts`: `safeReturnUrl` refuses `//host` and `/\host`. Test `login.spec.ts`.
- Accessibility: `axe-core` dev dependency + `a11y:stage` script; label-in-name fixes in `layout/sidebar.ts`
  and `layout/topbar.ts`; `ui/combobox.ts` clear button 24 px; `layout/command-palette.ts` selected-row
  contrast; `layout/layout-state.ts` `openPalette`/`closePalette` return focus (test `layout-state.spec.ts`).
  axe: 0 violations on the reachable screens, light and dark.
- Docs: `SECURITY_AUDIT.md`, `ACCESSIBILITY_AUDIT.md`, `PERFORMANCE_AUDIT.md`, `FINAL_QA_REPORT.md`,
  `RELEASE_READINESS.md`, `docs/BACKEND-HANDOVER.md`; HSTS step and checklist in `docs/DEPLOYMENT.md`;
  guides EN/BN; KNOWN_ISSUES B10/B11; stale API_COVERAGE rows fixed.
- Verified: tests 111/111, build OK (91.16 kB), browser under CSP with no console errors.

## 2026-12-01 · Repository metadata
Added the GitHub repository URL to `package.json`. Verified the existing `origin` remote already points to the same URL.
Fast-forwarded `main` to include `p1-completion` and pushed it to GitHub (`cee828f`).

## 2026-12-01 · Role label (session 3)
`auth.ts`: the fallback role label was "Administrator" for everyone; now "Super admin" (token `IsSuperAdmin`) or "User".
Verified: devtest01 shows "User" after signing in again. D4 deferred (needs admin sign-in, see NEXT_SESSION).

## 2026-12-01 · P2.3b API-down warning (session 3)
`api.ts` reports every response status to `connection.ts` (`noteResponse`), which probes `GET /T` with plain `fetch` (no
recursion through the transport) after a failure, throttled to one check per 5 s while OK and 30 s while down. New
`layout/connection-banner.ts` in the shell under the top bar. 101/101; build OK.

## 2026-12-01 · P3.4 Accessibility pass (session 3)
In-page checker (kept out of the repo) covering labels, names, ids, alt, tabindex, WCAG text contrast with oklch/gradients/
opacity, landmarks and h1. Changes: `styles.css` adds `--c-fill-brand/accent/pos/neg` (white text ≥5:1 in both themes) and
darkens light `muted/faint/pos/neg/warn/info` and dark `faint` to ≥4.5:1 on all surfaces; `button.ts` primary/danger/success,
selected chips (POS, table pager, users, menus), avatar gradients, logo and login panel use the fills; `pos-terminal.ts`
sr-only h1; `login.ts` form column is `<main>`; `overlays.ts` toasts announced through sr-only polite/assertive regions
(verified: a failed sign-in fills the assertive region); `shell.ts` skip link (first Tab stop, focuses `#main-content`
without touching the URL). Verified: 12 screens × 2 themes + palette + sign-in, zero findings; 95/95; build 91.1 kB.

## 2026-12-01 · P4.5 Request and bundle review (session 3)
Measured with `performance.getEntriesByType('resource')` in the dev preview (see TASK_BACKLOG P4.5 for the numbers).
No duplicate calls found; nothing changed.

## 2026-12-01 · P4.2b Token renewal tests (session 3)
New `core/lib/token-refresh.spec.ts` (9 tests, mocked `fetch`, real `api` transport and session storage). All pass first
time against the existing `token-refresh.ts`/`api.ts`; no code change needed. 95/95.

## 2026-12-01 · P4.3 Shared invoice totals (session 3)
`pos-terminal.ts` and `sales-form.ts` read every figure (gross, discount, net, due/change) from one
`totals = computed(() => invoiceTotals(...))`; the inline sums are gone. The POS computes the tracking
"received" from a first pass with nothing tendered, then the real pass with `giveChange`. Before posting, both
re-check (the form re-checks only the lines it sends) and stop with `toast.warn` + the problem sentence; the problem
is also shown under the totals with `role="alert"`. Payloads send `totals.received`. Invoice print uses the rounded
line totals. Tests: `invoice-totals.spec.ts` +6 edge cases (flat discount = total, 0.1+0.2, exact vs one cent over,
change after a percent discount, bad discount at the POS, 3-dp quantity); new `features/sales/invoice-totals.wiring.spec.ts`
mounts both pages and checks the `posApi.sales.create` payload (6 tests). 86/86, build OK (90.86 kB transferred).
Browser: signed in as devtest01; found B10 (no items for non-admin), so the live sale is pending an admin sign-in.

## 2026-12-01 · P3.3 Responsive pass (session 2)
Sweeps: 46 screens at 768 px (no page overflow); 13 editors + confirm + Ctrl+K at 768 and 375 px.
**Bug fixed:** on phones every modal panel was 489 px wide in a 375 px screen (cut off, Save off-screen), because the
dialog's `grid place-items-center` sized its implicit column to the max-content width of the one-line `truncate`
subheading. `shared/ui/modal.ts`: `grid-cols-1` on the shell and `min-w-0` on the panel. Same `grid-cols-1` on the POS
receipt overlay (`pos-terminal.ts`) and the overlay layer (`shared/ui/overlays.ts`). After: panels 12–363 px, Save
visible; desktop widths unchanged (branch 448 px, item 896 px).

## 2026-12-01 · P3.2 Filters kept in the URL (session 2)
`shared/route-search.ts`: `openFromRoute` now syncs both ways. Reading: `filtersFromParams` (a full address with `to`
restores the exact range; a document link only widens `from`). Writing: `paramsFromFilters` (defaults left out),
debounced 300 ms with replaceUrl; the router's echo of its own write is ignored so fast typing isn't overwritten.
`urlParam(key, signal, allowed)` for select filters. Wired into 9 lists (moved below the signals they read).
Document links (`open=`) reset filters they don't name. Verified: real typing kept intact; reload restored search,
dates, status and rows; a Ctrl+K link to a settled invoice cleared `status=due` and opened it. Tests: 66/66.

## 2026-12-01 · P3.1 POS keyboard flow (session 2)
`features/pos/pos-terminal.ts`: `onKey()` handles F2 or / (search), F3 (customer), F4 (received, selected),
F9 or Ctrl+Enter (checkout), Esc (receipt → `newSale()` refocuses search; else close the cart sheet). F3/F4/F9 open
the cart sheet on screens narrower than 80rem first. Visible kbd hints under Complete sale; `aria-keyshortcuts` on
search. Verified with real key presses on the dev API: RG-001 → Enter → F3 Shanti → F4 2000 → F9 →
BLI26120001 (due 1,000) → Esc → focus back in search. Then deleted BLI26120001 through the list (DELETE 200, RG-001
back to 41), which also covers the invoice-delete path left open in P2.6.

## 2026-12-01 · Fix: purchase edit wiped item sales prices
Found during the P3.3 mobile check (POS showed ALT Reagent Kit at ৳0.00). The API copies a purchase
line's `salesPrice` onto the item master "when sent" (docs ~line 1023). The purchase editor sent 0 for
lines with no sales price, which zeroed the item's list price. `purchase-form.ts` now sends
`salesPrice` only when it is above 0; `PurchaseDetail.salesPrice` is optional. Verified: re-saving
PI26110001 through the UI (PUT 200) leaves RG-001 at ৳3,200. The dev item was restored by API PUT.

## 2026-12-01 · P2 (branch `p1-completion`)
- P2.2 `customer-prices.ts`: atomic save. SaveAll when there are new rates, PATCH when only edits. E2E: SaveAll 200, PATCH 200, API rates correct.
- P2.3 `settings.ts` + `posApi.health()`: GET /p/T status with Recheck. E2E: "API and database OK".
- P2.4 `sales-list.ts`, `courier-board.ts`: own-records note for users without the IsSuperAdmin claim (display-only `hasSuperAdminClaim`).
- P2.5/P2.6 UI walk-through on the dev API: see TASK_BACKLOG. Stock/customer/supplier/cash balances identical after every re-save.

## 2026-12-01 · P1 (branch `p1-completion`)
- **Edit screens** for Receipt/Payment (`features/parties/settlement.ts`), Sales Return
  (`features/sales/sales-returns.ts`), Purchase Return (`features/purchase/purchase-returns.ts`), Stock
  Transfer (`features/stock/stock-transfers.ts`), Fund Transfer (`features/cash-bank/fund-transfers.ts`).
  Each list row has an Edit button (`can="edit"`); the editor opens pre-filled and saves with `PUT`.
  - Receipts/payments: `editableAllocations()` adds the voucher's own allocations back onto
    `Outstanding` (which counts them as paid and drops fully settled invoices). Party is locked on edit.
  - Returns: the original invoice/purchase is fetched (`GET /{id}`) to rebuild the grid; this return's
    quantities are filled in. Discount saved elsewhere is preserved. Unlinked returns get a clear message.
  - Fund transfers gained a print voucher.
  - Verified on the dev API: receipt edit persisted (remarks changed, allocation 100,000 kept); the other
    five re-saved unchanged with `PUT` 200; stock, customer, supplier and cash balances identical after.
- **Ctrl+K document details**: `core/lib/document-lookup.ts` (`findDocument`, `summarizeDocument`,
  `documentLink`, `DocumentLookupError`) and `layout/command-palette.ts` (preview panel, Edit when the
  menu's `edit` is granted, Print, Show in list, Back/Escape, per-number cache). Number pattern tightened to
  prefix + 8 or more digits.
  `shared/route-search.ts` `openFromRoute()` lets 9 lists run `view|edit|print` once the document loads,
  then removes `open` from the URL. Verified: PI → edit page, ST → print (iframe captured, carries the
  number), SR → edit form, unknown number → "No sales invoice has this number."
- Models: voucher lines carry `invoiceDate`/`invoiceNetTotal`; `SalesReturn.discountType`.
- Tests: 53/53 (new `document-lookup.spec.ts`, `settlement.spec.ts`). Production build OK (initial 90.8 kB transferred).

## 2026-12-01 · P0 (branch `p0-security`, 682b1e5)
Grants from `userMenu` only; `mayOpenPath`/`actionForPath`; `/pos` needs create; CSP + Permissions-Policy;
`theme-init.js`; critical CSS inlining off; `permissions.spec.ts`; `scripts/serve-prod.mjs`. Verified: 46
screens under CSP with no violations; restricted user checks.

## 2026-12-01 · Baseline (branch `biopro`, c2021cf)
Git set up on top of GitHub history (`KamrujjamanRony/pos`, `main` untouched). Earlier work (11-30/12-01): dev/prod
environments, permission mirror, lookup revalidation, invoice due net of vouchers, ContactMail body,
logout-all, Ctrl+K document numbers. Audit: `docs/AUDIT-2026-12-01.md`.
