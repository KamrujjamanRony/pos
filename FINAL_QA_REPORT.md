# Final QA report

Date: 2026-12-01 (session 5, two passes; session 6 verification pass). Environment: Windows 11, Angular 22.1.4, production build served by
`scripts/serve-prod.mjs 4400` (IIS headers and CSP), `/api` proxied to the **dev API**
`http://localhost:1005/p` (local IIS, SQL Server `db-POS` on this machine, demo data only). Pass 1: restricted
test user devtest01. Pass 2: the user signed in as admin in the browser pane. Session 6: the same admin session
(sign-in page checked on a separate origin so it stayed signed in). Nothing was pushed or deployed; no data was
created, changed or deleted in session 6.

Levels: **Unit** (automated, mocked API) · **Browser** (production build, dev API) · **API** (HTTP probe) ·
**Blocked** (reason).

## Session 8 (D6 deployment preparation)

- Tests 125/125; `npx ng build` OK, initial 349.52 kB / 89.18 kB transferred, no warnings.
- Production build on `serve-prod.mjs` (CSP, dev API, admin, read-only): Daily sales note and "Due (unadjusted)";
  gallery without upload button or file field; employee editor without photo field; documents dialog shows the
  "uploads off" note. axe 0 on these pages and the documents dialog, light and dark; no console errors.
- Public production checks (no sign-in, no writes): DNS, certificates, headers, `/api/T` health, B1 row-count probe.
- `VPS-Preflight.ps1` smoke-run on the developer PC (not elevated, so IIS sections empty): no script errors.
  All five deploy scripts parse without errors in Windows PowerShell 5.1.
- Not done (needs the VPS or approval): preflight on the VPS, install, deploy, post-deploy smoke test, login on
  production. The 46-route × 3-viewport sweep was not repeated (3 pages changed; the session 6/7 sweeps stand).

## Session 7 (API coverage audit)

| Check | Level | Result |
|---|---|---|
| Inventory vs docs | API docs | 195 operations; docs and Postman agree |
| Unauthenticated / unauthorised writes | API | 401 without a token; 403 naming menu + action without the grant; guest 401 |
| B1 / B2 / B4 / B10 | API | still reproduce (`docs/BACKEND-HANDOVER.md`, "Session 7 recheck") |
| B12 walk-in | API | `customerId: null` refused (400) → the frontend now requires a customer |
| POS + invoice without a customer | Browser | "Choose a customer", focus to the picker, 0 write requests; axe 0 |
| Kept records | API | BLI26120001 and customer id 3 unchanged |
| Test users | Browser | `qa-readonly`, `qa-cashier` created via `/admin/users` (user's OK) |
| Read-only role | Browser + API | 40 screens, no POS/admin; /pos, /admin/*, …/new redirected; no New/Edit/Delete visible; all writes 403 |
| Cashier role | Browser + API | POS, new invoice, customers, receipts open; purchases/users blocked; New customer/receipt only; delete 403; granted creates reach validation. **POS empty: B10** |
| Account menu (F23) | Browser | links follow the grants; "Sign out of all devices" for every user; axe 0; admin unchanged |
| logout-all | Browser + API | as qa-readonly: 200, signed out; both devices' refresh tokens → 401 |
| Tests / build | Unit | 125/125; build OK, 91.28 kB transferred |
| F8 Angular 22.3.0 | Unit + Browser | 125/125; 89.08 kB; 46 routes light + dark axe 0, no console errors; Ctrl+K → edit form |

## Automated

| Check | Result |
|---|---|
| `npx ng test --watch=false` | **119/119 pass**, 18 files (session 6; 116 at its start) |
| `npx ng build` | **Pass**, no warnings; initial 344.92 kB raw / **91.28 kB** transferred |
| `npm audit --omit=dev` | 2 high (Angular router SSR-only; zod in CLI tooling): F8, needs approval |
| axe-core 4.14.1 | **0 violations on all 46 routes, both edit pages and sign-in, light and dark** (session 6 final build) |

## Live POS sale (Browser, admin, dev API)

Test customer created for it: **QA TEST CUSTOMER (session 5)** (id 3, contact 01000000000, address
"Test record for POS verification - not a real customer").

| Step | Expected (API rules) | Seen | Result |
|---|---|---|---|
| Products and customers load | catalogue + customers for an admin | 2 items, 2 customers | Pass |
| Cart: 2 × ALT Reagent Kit @ ৳3,200 | line ৳6,400 | ৳6,400.00 | Pass |
| Discount 10 % | ৳640, payable ৳5,760 | −৳640.00, ৳5,760.00 | Pass |
| Discount 150 % | refused, no request | inline warning; Complete sale sent nothing | Pass |
| Received ৳6,000 | change ৳240 | "Change to return 240.00" | Pass |
| Request `POST /api/SalesEntry` | `receiveAmount` = payable | `{branchId:2, customerId:3, details:[{itemId:2, salesPrice:3200, quantity:2}], discount:10, discountType:"Percent", receiveAmount:5760, paymentMode:"Cash", paymentAccountId:1, postBy:"Aman"}` | Pass |
| Response | saved | 200, **BLI26120001**, total 6400, discountAmount 640, netTotal 5760, totalDue 0 | Pass |
| Stock | ALT −2 | 41 → 39 | Pass |
| Receipt print | invoice no., lines, totals | receipt-BLI26120001: gross 6,400, discount −640, net 5,760, received 5,760, due 0 | Pass (print captured, no dialog) |
| A4 invoice print | same + branch, amount in words | "PAID", Chattogram Branch, "five thousand seven hundred sixty taka only" | Pass |
| Reprint from invoice list | same totals | identical, plus "Discount (10%)", "Sold by" | Pass |
| Invoice form overpayment (৳5,000 on ৳3,200) | refused, no request | inline warning, Post invoice sent nothing | Pass |
| **Branch** | the cashier's branch | **always the first listed (Chattogram)**; no picker | **Bug, fixed** (`db6011f`): Branch picker, remembered per workstation; browser-checked |
| Exact payment | change 0.00 | "−0.00" | **Bug, fixed**; browser-checked |
| Walk-in sale (`customerId: null`) | docs say required | not tested: a rejected-write probe was blocked by the session's permission rules | Open question B12 |

The test sale **BLI26120001** and the test customer are still in the dev database. The user chose to keep
them (2026-12-01).

## Admin screens (Browser)

All 46 routes opened through the sidebar as admin: each showed its `h1`, no request failed, axe clean after
fixes. Found and fixed: POS cart scroll region not keyboard-reachable; courier-board button name; staff report
list markup; employee card `dl`/heading order.

## Session 6 verification (Browser, admin, dev API, read-only)

| # | Check | Result |
|---|---|---|
| 1 | Sign-in accessibility re-scan (`127.0.0.1:4400/login`, own storage origin) | axe 0, light + dark, clean and error states. **Fixed:** field errors not linked to their inputs (all forms), focus not moved to the first invalid field |
| 2 | Screen-reader exposure (no NVDA/JAWS installed: accessibility tree + live-region capture) | **Fixed:** silent in-app navigation (page name now announced), silent POS add-to-cart (now announced), loading bar outside landmarks. Dialogs, Ctrl+K combobox/listbox, toasts: pass. Real NVDA listening pass still open |
| 3 | 200 % zoom (640×400 CSS px) and 400 % reflow (320×256) | All 46 routes + sign-in pass, measured on the `<main>` scroller. The first run measured only the document and missed four overflows; the screenshot pass found them and fixed them (`319549c`): forms at 1280 px, POS below 1280 px, Sales invoices, Menu registry at 320 px |
| 4 | All 46 admin routes re-checked on the final build | axe 0 light + dark, every `h1`, no request ≥ 400. Edit invoice / edit purchase also 0. **Fixed:** Rate box cut "3200" to "320" in editor tables; "1 lines"/"1 units" wording |
| 5 | 13 screenshots | **All 13 retaken** on the final build with the admin shown as "Demo Admin" and the API address as `api.example.com` (display only). Receipt dialog reproduced without posting a sale. Details: `docs/screenshots/README.md` |
| 6 | English and Bangla guides | Same structure and facts; each links the same 7 screenshots, all resolve (the other 6 are indexed in `docs/screenshots/README.md`); every UI label named exists in the code. **Fixed:** step 4.2 (cart is on screen at ≥ 1280 px; Review & pay only on smaller screens), both languages |
| 7 | Backlog review | No safe, unblocked item left. Open: F8 (approval), P4.4 (approval), D6 (approval + API), P2.1 (B9), P5.6 (B12), P5.1 real NVDA pass (manual) |
| 8 | Backend hand-over | `docs/BACKEND-HANDOVER.md` consolidated: B1, B2, B10, B4, B12 each with impact, wanted fix, acceptance test and frontend follow-up |
| — | Kept test data | Sale BLI26120001 and QA TEST CUSTOMER (session 5) confirmed present (read-only) |

## Other observations

- Daily sales report "Still due" ৳560,000 vs invoice list ৳460,000: the report is the server's figure and
  ignores receipts (B4). Documented in both guides.
- Settings → Connection names the build's configured API even under the local test server (F15).
- Idle traffic ≈ 19 requests/minute per open tab (PERFORMANCE_AUDIT).
- New invoice **Cancel** with lines entered now asks "Discard this draft?"; Keep editing and Discard both checked in the browser (F16).

## Restricted user (pass 1)

POS empty-catalogue message, role label, direct-URL bounce, skip link, Ctrl+K focus return: pass. B10 probe:
non-admin tokens see only their own rows (`docs/BACKEND-HANDOVER.md`).

## Not verified

- A real screen-reader listening pass (NVDA/JAWS): exposure was verified, voicing was not.
- Walk-in sale behaviour (B12).
- Production (not deployed).

## Local commits (not pushed)

`94dcaa4`, `acdbf07`, `adce0d3`, `861f261`, `2c387f4` (pass 1) · `db6011f` POS branch + −0 ·
`ce74734` accessibility sweep · `ca13e16` discard-draft guard · `4ff9f7a`, `a9fe631` docs. Session 6: `626ba74` accessibility and editor fixes,
plus the session-6 documentation commit.
