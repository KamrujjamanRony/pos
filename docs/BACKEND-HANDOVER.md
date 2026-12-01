# Backend handover: API issues the frontend cannot fix

For the owner of the BioPro POS .NET API (`D:\IIS\pos\server`, no source in this repository).
Consolidated 2026-12-01 (session 6); every item re-probed in session 7 (see "Session 7 recheck"). Evidence comes from plain HTTP calls against the dev API
`http://localhost:1005/p` and from the API docs (`D:\IIS\pos\docs\30-11-2026\docs\README.md`, cited
as "docs §line"). No credentials or tokens are reproduced here.

## Summary

| # | Severity | Blocks | Problem in one line | Frontend change after the fix |
|---|---|---|---|---|
| **B1** | Critical | Any deployment with real data | Every read endpoint answers without a token | None |
| **B2** | High | Any deployment with real data | JWT `aud`/`iss` are placeholders | None |
| **B10** | High | Cashier (non-admin) accounts | Non-admins see only rows they posted, even master data | None |
| **B4** | Medium | Accurate "due" in lists and reports | `totalDue` never reflects later receipts/payments; no list-level outstanding | Optional: drop the client workaround |
| **B12** | Low (confirmed; frontend done) | Walk-in counter sales | `customerId: null` is refused with an unhelpful 400; docs require a customer | Done (s7): customer required. Optional API: a clearer error code |

Order of work suggested: B1 → B2 → B10 → B4 (B12 needs no API change).

## Session 7 recheck (2026-12-01, dev API, read-only; counts and status codes only)

| # | Fresh result | State |
|---|---|---|
| B1 | No token: `ItemRegistration`, `CustomerRegistration`, `SupplierRegistration`, `SalesEntry`, `Employee`, `Receipt`, `Menu` Search → 200 with rows; `CashBook/Balance`, `Loan/Balance`, `PartyLedger/CustomerBalance`, `Stock/Search`, `Report/DailySales`, `SalesEntry/ByInvoiceNo/…` → 200. `User/Search` → 401. Note: the docs mark these reads "—" (no auth), so this is the documented design, but it still exposes all business data. | **Open** |
| B2 | Fresh non-admin token: `aud` = `https://your-frontend-domain.com`, `iss` = `https://localhost:1001`. | **Open** |
| B10 | Non-admin token vs no token, body `{}`: items 0 vs 2, customers 0 vs 2, suppliers 0 vs 1, sales 0 vs 4, customer prices 0 vs 2; branches 2 vs 2, stock 2 vs 2. | **Open** |
| B4 | `SalesEntry/Search` Σ`totalDue` = 560,000; receipt allocations 100,000; `Report/DailySales` Σ`totalDue` = 560,000 (UI list shows 460,000). | **Open** |
| B12 | `POST /SalesEntry` with `customerId: null` (and no lines, so nothing could be saved) → 400 `VALIDATION_ERROR` "The request field is required." (the whole body fails to bind). Same body with `customerId: 1` → 400 "At least one product is required." So `null` is refused before any business check. | **Confirmed**; frontend fixed |
| B11 | Docs (§19) now say the server stamps `postBy` from the token and ignores the body value. Not write-tested. | Answered on paper |
| B9 | Gallery has 0 images and the only employee has no photo/NID/documents, so there is no stored file to request. | **Unverified** (no test file; uploading one needs approval) |
| Writes | No token → 401 on POST/PUT/DELETE `Branch`; non-admin without the grant → 403 "Required permission 'create' on menu 'Branch'"; guest `g-token` → 401 on writes and `User/Search`. | Working as documented |
| B5 | The non-admin token carries `Permission_*` claims for every top-level menu (Admin, Expense, Loan, …) although the user is granted none of them; the frontend ignores claims and reads only `userMenu` grants. | Open (low); not used |

Related questions that are not part of this hand-over set are at the end (B11, B3, B9).

---

## B1 · Critical · Reads work without a token

**What happens:** `POST /p/{Module}/Search`, `/Ledger`, `/Balance`, `/Report/*`, `/Outstanding/{id}` and
`GET /By…No/{no}` return 200 with full data and no `Authorization` header. The docs mark these routes `—`
(no auth), so it is by design today.

**Impact:** anyone who can reach the API reads customers, employees (NID, salary), invoices, cash, bank and
loan balances.

**Wanted:** `[Authorize]` plus the module's `view` permission on every read. Keep anonymous only
`Authentication/Login`, `guest-token`, `refresh-token` and `GET /T` (health).

**Acceptance test:** `POST /p/CustomerRegistration/Search {}` with no header → 401. Same call with a valid
token of a user granted Customer `view` → 200 with rows.

**Frontend:** no change. It already sends the bearer token on every call except the three auth routes, and
handles 401 by renewing the token once, then signing out (`token-refresh.spec.ts`).

## B2 · High · Placeholder JWT audience and issuer

**What happens:** tokens carry `aud = https://your-frontend-domain.com` and `iss = https://localhost:1001`.

**Impact:** tokens are not bound to this deployment; any service that trusts the same key accepts them.

**Wanted:** real values in the API's JWT settings (for example `iss` = the API origin,
`aud` = the site origin), and `ValidateIssuer` / `ValidateAudience` = true.

**Acceptance test:** decode a fresh token: `aud`/`iss` show the real origins; a token signed with the
right key but a wrong `aud` is refused with 401.

**Frontend:** no change (it never reads `aud`/`iss`).

## B10 · High · Signed-in non-admins see only rows they posted; anonymous callers see everything

**Symptom:** a user without the `IsSuperAdmin` claim (test user `devtest01`, granted Item/Customer/Sales
`view`) gets an empty POS catalogue and customer list.

**Probe** (same body `{}` for every call; counts only):

| Route | Anonymous | devtest01 token |
|---|---|---|
| `ItemRegistration/Search` | 2 | **0** |
| `CustomerRegistration/Search` | 1 | **0** |
| `SupplierRegistration/Search` | 1 | **0** |
| `ItemOpening/Search` | 1 | **0** |
| `CustomerOpening/Search` | 1 | **0** |
| `CustomerItemPrice/Search` | 2 | **0** |
| `SalesEntry/Search` | 3 | **0** (B3) |
| `Stock/Search`, `Branch/Search`, `Category/Search`, `Unit`, `Brand`, `Origin`, `Area`, `Referred` | n | n (same) |

- Every route that returns 0 belongs to a table with a `postBy` column, and all existing rows have
  `postBy = "Aman"`. Every unaffected route has no `postBy` column.
- With the token **and** an explicit filter (`{"postBy":"Aman"}` or `{"id": <existing id>}`) the result is
  still 0, so the server replaces or overrides the filter for non-admins.
- All calls are 200 with `success: true`: no permission error, just an empty list.

**Conclusion:** an undocumented row-level rule "non-super-admins see only rows where `postBy` = their user
name", applied to master data as well as to invoices. Not a frontend defect (the app sends the `{}` body the
docs describe) and not a menu-permission problem (the `view` grants are in the token).

**Wanted (pick one and document it):**
1. Master data (items, customers, suppliers, openings, customer prices) visible to every user with the
   module's `view` grant, regardless of `postBy`. Most likely intended: a cashier sells items they did not
   register.
2. If own-rows scoping is intended for documents (B3), keep it for `SalesEntry`/returns only, and document it.
3. Either way, the same rule for anonymous calls (today anonymous sees more than a signed-in user; see B1).

**Acceptance test:** sign in as a non-admin with Item Registration `view`;
`POST /p/ItemRegistration/Search {}` with the bearer token returns the same rows as for an admin.

**Frontend:** no change. The POS shows "No items to sell" (with this explanation for non-admins) only while
the list is really empty (`pos-terminal.empty.spec.ts`).

## B4 · Medium · "Due" never reflects later receipts and payments

**What happens:** per the docs, `totalDue` = `netTotal − receiveAmount` on sales (docs §1227) and
`netTotal − cashPayment` on purchases (docs §992), fixed at the time of the invoice. Receipts and supplier
payments settle invoices later (docs §1675–1764), but nothing on `SalesEntry/Search`,
`PurchaseEntry/Search` or `Report/DailySales` (`totalDue`, docs §1852) changes. The only settled figure is
`GET /Outstanding/{partyId}`, **one party at a time**.

**Evidence (dev data, session 5):** after a ৳100,000 receipt against BLI26110001, the Daily sales report
still says ৳560,000 due; invoices minus receipts give ৳460,000 (the invoice list shows ৳460,000 because
of the frontend workaround below).

**Impact:** any client that trusts `totalDue` overstates receivables and payables; reports disagree with
the ledgers.

**Wanted (either):**
1. Add `settledByVouchers` and `outstandingAmount` (the fields `/Outstanding` already computes) to each row
   of `SalesEntry/Search` and `PurchaseEntry/Search`, and a settled "due" to `Report/DailySales`; or
2. an `Outstanding/Search` for all parties at once (`{ fromDate, toDate, branchId }`).
Also document which "due" each report shows.

**Acceptance test:** record a receipt of X against an invoice; that invoice's row in `SalesEntry/Search` and
the day's `Report/DailySales` due both drop by X.

**Frontend today:** lists compute the settled due themselves (`salesWithSettlements`,
`purchasesWithSettlements` in `src/app/core/lib/pos-api.ts`: one extra `Receipt/Search` or `Payment/Search`
from the start of the date range, whose allocation lines are subtracted per invoice). The Daily sales report
shows the server figure, and both user guides explain the difference. After the fix the workaround can be
removed (one request less per list); nothing breaks if it stays.

## B12 · Low · Walk-in sales: `customerId: null` is refused (confirmed session 7)

**What happens:** the docs say `branchId`, `customerId` and at least one `details` row are required on
`POST /p/SalesEntry` (docs §1170) and that `customerId` is checked against `tb_CustomerRegistration`. The
POS and the New invoice form offer **Walk-in customer** (the default), which sends `customerId: null`.

**Evidence (session 7, a body that cannot save anything because it has no lines):** `customerId: null` →
400 `VALIDATION_ERROR`, details "The request field is required." (model binding rejects the whole body);
`customerId: 1` → 400 "At least one product is required.". So a walk-in sale with `null` could never post.

**Frontend (done, session 7):** the POS and the invoice form require a customer, say why ("Choose a customer"),
move focus to the picker and send nothing. The guides tell shops to register one "Walk-in" customer for counter
sales. Tests: `invoice-totals.wiring.spec.ts` (3).

**Optional for the API owner:** return a field-level error (for example `customerId is required`) instead of
"The request field is required.", and, if wanted, a flagged walk-in customer record the UI could preselect.

---

## Related questions (not in this hand-over set)

- **B11 `postBy` from the request body.** Answered by the docs (§19, 30-11-2026 set): the server stamps
  `postBy` from the token and ignores the body value. Not write-tested; worth one check by the API owner.
- **B3** `SalesEntry/Search` returns only the caller's own invoices for non-admins (part of B10);
  reports and the dashboard stay company-wide, so the list and the totals disagree for those users.
- **B9** `/uploads/{file}` and `/p/uploads/{file}` return 404, so gallery images, employee photos and
  documents cannot be shown.
