# Backend handover: API issues the frontend cannot fix

For the owner of the BioPro POS .NET API (`D:\IIS\pos\server`, no source in this repository).
Evidence was gathered with plain HTTP calls against the dev API `http://localhost:1005/p` on 2026-12-01.
No credentials or tokens are reproduced here. Order = priority.

## B1 · Critical · Reads work without a token

`POST /p/{Module}/Search`, `/Ledger`, `/Balance`, `/Report/*`, `/Outstanding`, `GET /By…No` answer 200
with full data and no `Authorization` header. The docs mark these routes `—` (no auth), so it is by
design today, but it exposes customers, employees (NID, salary), invoices, cash and loans to anyone who
can reach the API.

**Wanted:** `[Authorize]` (plus the module's `view` permission) on every read. The frontend already sends
the bearer token on every call except `Authentication/Login`, `guest-token` and `refresh-token`, so no
frontend change is needed.

## B2 · High · Placeholder JWT audience/issuer

Tokens carry `aud = https://your-frontend-domain.com` and `iss = https://localhost:1001`.

**Wanted:** real values in the API's JWT settings, and validation of both.

## B10 · High · Signed-in non-admins see only rows they posted; anonymous callers see everything

**Symptom:** a user without the `IsSuperAdmin` claim (test user `devtest01`, granted Item/Customer/Sales
view) gets an empty POS catalogue and customer list.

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
- Searching with the token **and** an explicit filter (`{"postBy":"Aman"}` or `{"id": <existing id>}`)
  still returns 0, so the server replaces or overrides the filter for non-admins.
- All calls are 200 with `success: true`: there is no permission error, just an empty list.

**Conclusion:** an undocumented row-level rule "non-super-admins see only rows where `postBy` = their
user name", applied to master data (items, customers, suppliers, openings, price lists) as well as to
invoices (B3). It is not a frontend defect: the app sends the same `{}` body the docs describe. It is not
a menu-permission problem: devtest01's `view` grants are present in its token.

**Wanted (pick one and document it):**
1. Master data (items, customers, suppliers, openings, customer prices) visible to every user with the
   module's `view` grant, regardless of `postBy`. Most likely intended: a cashier must be able to sell
   items they did not register.
2. If own-rows scoping is intended for documents (B3), keep it for `SalesEntry`/returns only, and say so
   in the docs.
3. Either way, apply the **same** rule to anonymous calls (today anonymous sees more than a signed-in
   user; see B1).

**How to re-test:** sign in as a non-admin with Item Registration `view`, then
`POST /p/ItemRegistration/Search {}` with the bearer token: it should return the same rows as an admin.
The frontend then needs no change; its POS shows "No items to sell" only when the list really is empty.

## Related questions

- **`postBy` is taken from the request body** in every documented write. If the server stores it as
  sent, a user can post under someone else's name and, with B10, choose who can see the record. Please
  confirm the server stamps `postBy` from the token. (Not tested: it needs a write the test user may not
  make.)
- **B12 walk-in sales:** the docs say `customerId` is required on `POST /p/SalesEntry`, but the frontend
  offers "Walk-in customer" and sends `null`. Does the API accept `null`? If not, is there a designated
  walk-in customer record the frontend should use?
- **B4 in reports:** `Report/DailySales` "due" ignores receipts, like `totalDue`. With the dev data the
  report says ৳560,000 still due while invoices minus receipts give ৳460,000.
- **B3** `SalesEntry/Search` own-invoices rule for non-admins: undocumented; reports and the dashboard
  stay company-wide, so the totals and the list disagree for those users.
- **B9** `/uploads/{file}` and `/p/uploads/{file}` return 404, so gallery images, employee photos and
  documents cannot be shown.
