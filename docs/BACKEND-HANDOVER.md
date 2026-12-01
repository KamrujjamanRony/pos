# Backend handover: API issues the frontend cannot fix

For the owner of the BioPro POS .NET API (`D:\IIS\pos\server`, no source in this repository).
Consolidated 2026-12-01 (session 6). Evidence comes from plain HTTP calls against the dev API
`http://localhost:1005/p` and from the API docs (`D:\IIS\pos\docs\30-11-2026\docs\README.md`, cited
as "docs §line"). No credentials or tokens are reproduced here.

## Summary

| # | Severity | Blocks | Problem in one line | Frontend change after the fix |
|---|---|---|---|---|
| **B1** | Critical | Any deployment with real data | Every read endpoint answers without a token | None |
| **B2** | High | Any deployment with real data | JWT `aud`/`iss` are placeholders | None |
| **B10** | High | Cashier (non-admin) accounts | Non-admins see only rows they posted, even master data | None |
| **B4** | Medium | Accurate "due" in lists and reports | `totalDue` never reflects later receipts/payments; no list-level outstanding | Optional: drop the client workaround |
| **B12** | Low (needs an answer) | Walk-in counter sales | Docs require `customerId`; the UI offers "Walk-in customer" (`null`) | Depends on the answer (see B12) |

Order of work suggested: B1 → B2 → B10 → B12 (an answer is enough) → B4.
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

## B12 · Low · Walk-in sales: is `customerId: null` accepted?

**What happens:** the docs say `branchId`, `customerId` and at least one `details` row are required on
`POST /p/SalesEntry` (docs §1170) and that `customerId` is checked against `tb_CustomerRegistration`. The
POS and the New invoice form offer **Walk-in customer** (the default), which sends `customerId: null`.

**Not tested live:** a probe that might create a sale was not run without approval; every sale on the dev
database names a customer (including the kept test sale BLI26120001).

**Question for the API owner:** does `POST /p/SalesEntry` accept `customerId: null`?
- **Yes:** please document it (and how such sales appear in customer reports). Frontend: no change.
- **No (400):** either (a) provide a designated walk-in customer record (an id the frontend can look up,
  for example a flag on `CustomerRegistration`), and the frontend will preselect it; or (b) confirm that a
  customer is always required, and the frontend will remove the Walk-in option and require a choice. Both are
  small frontend changes (POS and invoice form).

**Acceptance test:** `POST /p/SalesEntry` with `customerId: null`, one line and `receiveAmount` = net:
expected 200 with an invoice number, or a documented 400 code.

---

## Related questions (not in this hand-over set)

- **B11 `postBy` from the request body.** Every documented write takes `postBy` from the client. If the
  server stores it as sent, a user can post under someone else's name and, with B10, decide who sees the
  record. Please confirm the server stamps `postBy` from the token. The frontend sends the signed-in user
  name and never falls back to another name.
- **B3** `SalesEntry/Search` returns only the caller's own invoices for non-admins (part of B10);
  reports and the dashboard stay company-wide, so the list and the totals disagree for those users.
- **B9** `/uploads/{file}` and `/p/uploads/{file}` return 404, so gallery images, employee photos and
  documents cannot be shown.
