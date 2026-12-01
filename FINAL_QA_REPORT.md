# Final QA report

Date: 2026-12-01 (session 5, two passes). Environment: Windows 11, Angular 22.1.4, production build served by
`scripts/serve-prod.mjs 4400` (IIS headers and CSP), `/api` proxied to the **dev API**
`http://localhost:1005/p` (local IIS, SQL Server `db-POS` on this machine, demo data only). Pass 1: restricted
test user devtest01. Pass 2: the user signed in as admin in the browser pane. Nothing was pushed or deployed.

Levels: **Unit** (automated, mocked API) · **Browser** (production build, dev API) · **API** (HTTP probe) ·
**Blocked** (reason).

## Automated

| Check | Result |
|---|---|
| `npx ng test --watch=false` | **116/116 pass**, 16 files (101 at session start) |
| `npx ng build` | **Pass**, no warnings; initial 344.87 kB raw / **91.24 kB** transferred |
| `npm audit --omit=dev` | 2 high (Angular router SSR-only; zod in CLI tooling): F8, needs approval |
| axe-core 4.14.1 | **0 violations on all 46 routes, light and dark** (admin session) |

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

The test sale **BLI26120001** and the test customer are still in the dev database. They were not deleted:
deletion needs the user's explicit OK.

## Admin screens (Browser)

All 46 routes opened through the sidebar as admin: each showed its `h1`, no request failed, axe clean after
fixes. Found and fixed: POS cart scroll region not keyboard-reachable; courier-board button name; staff report
list markup; employee card `dl`/heading order.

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

- Sign-in page re-scan (would sign the admin out); screen reader; 200 % zoom.
- Walk-in sale behaviour (B12).
- Production (not deployed).

## Session-5 commits (local, not pushed)

`94dcaa4`, `acdbf07`, `adce0d3`, `861f261`, `2c387f4` (pass 1) · `db6011f` POS branch + −0 ·
`ce74734` accessibility sweep · `ca13e16` discard-draft guard · plus the documentation commit for pass 2.
