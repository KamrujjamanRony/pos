# Backend handover: API issues the frontend cannot fix

For the owner of the BioPro POS .NET API (`D:\IIS\pos\server`, no source in this repository).
Updated 2026-12-01 (session 7, final audit). Evidence comes from plain HTTP calls against the dev API
`http://localhost:1005/p` and from the API docs (`D:\IIS\pos\docs\30-11-2026\docs\README.md`, cited as
"docs §line"). Only status codes, counts and totals were recorded; no credentials or tokens appear here.

**How the evidence was collected.** "Anonymous" = no `Authorization` header. "Non-admin token" = signed in as a
dev test user without the `IsSuperAdmin` claim (`devtest01`, `qa-readonly`, `qa-cashier`; their passwords are kept
outside the repository). The final audit (10:59 UTC) used anonymous read-only calls only, because signing in stores
a refresh token in the database; B2 and B10 therefore cite the token probes made earlier the same day (session 7).

## Summary

| # | Severity | State | Blocks | Frontend after the fix |
|---|---|---|---|---|
| **B1** | Critical | Open (re-probed 10:59 UTC) | Any deployment with real data | No change |
| **B2** | High | Open (token probe, session 7) | Any deployment with real data | No change |
| **B10** | High | Open (token probe, session 7) | **Every non-admin account; cashier POS sales are impossible** | No change |
| **B4** | Medium | Open (re-probed 10:59 UTC) | Correct "due" in the Daily sales report | Optional: drop the list workaround |
| **B9** | Medium | Open; not re-testable (no stored file) | Gallery images, employee photo/NID/documents | Build links once the URL is confirmed (P2.1) |
| B12 | Low | Closed in the frontend (customer required) | — | Done |

Suggested order: B1 → B2 → B10 → B9 → B4. None of these is marked fixed in any project document until a fresh
probe shows the acceptance criteria below passing.

---

## B1 · Critical · Business data readable without a token

| | |
|---|---|
| **Endpoints** | `POST /p/{Module}/Search` for every module except `User`; `POST /p/CashBook/Balance`, `/Ledger`; `POST /p/Loan/Balance`, `/Ledger`; `POST /p/PartyLedger/*`; `POST /p/Report/*`; `POST /p/Stock/Search`, `/Ledger`; `GET /p/{Module}/By…No/{no}`; `GET /p/{Receipt,Payment}/Outstanding/{id}` |
| **Expected (docs)** | The docs mark these reads "—" (no auth), so today's behaviour is **as documented**. It is still a release blocker: the data includes personal and financial records. |
| **Actual** | No token → 200 with rows: `CustomerRegistration` 2, `Employee` 1, `SalesEntry` 4, `Receipt` 1, `Payment` 1, `CashBook/Balance` 2, `Loan/Balance` 1, `PartyLedger/CustomerBalance` 1, `GET SalesEntry/ByInvoiceNo/BLI26120001` 200. Employee rows include `mobileNumber`, `nidNumber`, `presentAddress`, `permanentAddress`, `salary`, `nidCardUrl`. Only `User/Search` → 401. |
| **Reproduce** | `curl -s -X POST http://localhost:1005/p/Employee/Search -H "Content-Type: application/json" -d "{}"` |
| **Evidence** | Session 5, session 7 and the final anonymous probe (2026-12-01 10:59 UTC). **Session 8 (D6): open on production**: anonymous `POST https://apibiopro.amanstall.com/p/{Branch,CustomerRegistration,Employee}/Search` → 200 with rows (only counts recorded), also through `https://biopro.amanstall.com/api/...`. `Authorization: Bearer <garbage>` is still served anonymously (dev API), so a proxy rule that only checks for the header does not help. The API also applies pending migrations on start: back up the DB before restarting it. |
| **Impact** | Anyone who can reach the API reads customers, employees (NID, salary), invoices, cash, bank and loans. |
| **Required fix** | `[Authorize]` plus the module's `view` permission on every read. Anonymous only for `Authentication/Login`, `refresh-token`, `guest-token`, `forgot-password`, `reset-password` and `GET /p/T`. Update the docs. |
| **Acceptance criteria** | 1. `POST /p/CustomerRegistration/Search {}` without a header → 401. 2. Same call with a token whose user has Customer Registration `view` → 200 with rows. 3. Same call with a token lacking that `view` → 403 naming the menu. 4. `GET /p/T` still 200 anonymously. |
| **Frontend** | No change needed. It sends the bearer token on every call except the auth routes and renews once on 401 (`token-refresh.spec.ts`). |

## B2 · High · Placeholder JWT audience and issuer

| | |
|---|---|
| **Endpoints** | `POST /p/Authentication/Login`, `POST /p/Authentication/refresh-token` (the tokens they issue) |
| **Expected** | Tokens bound to this deployment (real `aud`/`iss`, validated). |
| **Actual** | `aud` = `https://your-frontend-domain.com`, `iss` = `https://localhost:1001` (decoded from a fresh non-admin token, session 7). |
| **Reproduce** | Sign in, split the returned `token` on `.`, base64url-decode the middle part, read `aud` and `iss`. |
| **Impact** | Tokens are not tied to this API/site; any service sharing the signing key accepts them. |
| **Required fix** | Real values in the JWT settings (`iss` = API origin, `aud` = site origin) with `ValidateIssuer` and `ValidateAudience` on. |
| **Acceptance criteria** | 1. A fresh token shows the real `aud`/`iss`. 2. A token signed with the right key but another `aud` → 401. |
| **Frontend** | No change (it never reads `aud`/`iss`). |

## B10 · High · Non-admins see only rows they posted: cashier POS sales are impossible

| | |
|---|---|
| **Endpoints** | `POST /p/ItemRegistration/Search`, `/CustomerRegistration/Search`, `/SupplierRegistration/Search`, `/ItemOpening/Search`, `/CustomerOpening/Search`, `/CustomerItemPrice/Search`, `/SalesEntry/Search`, `/Receipt/Search` (and, by the same rule, `/Employee/Search`; its table has `postBy`, not probed with a token) |
| **Expected (docs)** | `Search` with `{}` returns the full list (docs: "Send `{}` for the full list"). No row-level rule is documented. Write permission is per menu and action. |
| **Actual** | With a non-admin token, every table with a `postBy` column returns **only the rows that user posted**; an explicit `{"id": n}` or `{"postBy": …}` filter is overridden. All 200, `success: true`, empty lists. Tables without `postBy` (branches, lookups, cash accounts, stock) are unaffected. |
| **Evidence** | `qa-cashier` (session 7), body `{}`: items **0** (anonymous 2), customers **0** (2), sales **0** (4), receipts **0** (1); branches 2 (2), stock 2 (2), cash in hand 1 (1). `qa-readonly` the same. `devtest01` (session 5): suppliers, item/customer openings, customer prices also 0. Anonymous final probe: `ItemRegistration`, `CustomerRegistration`, `Employee`, `CustomerItemPrice` rows carry `postBy`; `Branch`, `Referred`, `CashInHand`, `CashAtBank` do not. |
| **Reproduce** | Sign in as a non-admin with Item Registration `view`; `POST /p/ItemRegistration/Search {}` with the token → `[]`; without the token → all items. |
| **Impact** | See "Why cashier sales are blocked" below. Also: non-admin managers see empty customer, supplier and invoice lists while dashboards and reports (no `postBy` filter) show company-wide totals. |
| **Required fix** | Master data (items, customers, suppliers, employees, openings, customer prices) visible to every user with the module's `view` grant, whoever posted it. If own-rows scoping is intended for documents (invoices, receipts), document it and keep it to those routes. Apply one rule to anonymous calls too (see B1). |
| **Acceptance criteria** | With a `qa-cashier` token: 1. `ItemRegistration/Search {}` returns the same items as an admin. 2. `CustomerRegistration/Search {}` returns the same customers as an admin. 3. `Employee/Search {}` returns the employees. 4. In the app, `qa-cashier` opens `/pos`, adds an item, picks a customer and completes a sale (200 with an invoice number), and the stock falls by the quantity sold. |
| **Frontend** | No change needed. The POS already shows "No items to sell" with a B10 explanation for non-admins (`pos-terminal.empty.spec.ts`). |

### Why cashier sales are blocked (exact data the POS lacks)

A cashier (`qa-cashier`: Sales Entry `create`, Customer Registration `create`, Item Registration / Branch /
Cash In Hand `view`) opens `/pos`. The screen loads these lists:

| POS needs | Call | Cashier gets | Effect |
|---|---|---|---|
| Items to sell | `POST /p/ItemRegistration/Search {}` | **0 rows** (B10) | No product tiles: "No items to sell". No line can be added, and `POST /p/SalesEntry` needs at least one line ("At least one product is required.") |
| Customer (required) | `POST /p/CustomerRegistration/Search {}` | **0 rows** (B10) | No customer to pick; the API refuses a sale without one (B12). The cashier could register a customer, but still has no items. |
| Sold by | `POST /p/Employee/Search {}` | expected 0 (same rule; not probed with a token) | Optional field; not blocking. |
| Agreed rates | `POST /p/CustomerItemPrice/Search` | 0 rows (B10) | List prices apply; not blocking. |
| Branch, cash/bank accounts, stock | `Branch`, `CashInHand`, `CashAtBank`, `Stock/Search` | full lists | Work. |

So the sale is blocked by the **item catalogue** (and the customer list) coming back empty for a signed-in
non-admin. The cashier's permissions are correct: the server accepts their `POST /p/SalesEntry` (it reaches
validation, 400 "At least one product is required." for a body with no lines) and refuses what they were not
granted (403).

## B4 · Medium · "Due" never reflects later receipts and payments

| | |
|---|---|
| **Endpoints** | `POST /p/SalesEntry/Search`, `POST /p/PurchaseEntry/Search` (`totalDue`), `POST /p/Report/DailySales` (`totalDue`) |
| **Expected (docs)** | `totalDue` = `netTotal − receiveAmount` at entry (docs §1227, §992); receipts and payments settle invoices later (docs §1675–1764). The docs do not say whether reports show the settled or the original due. |
| **Actual** | `totalDue` never changes after a receipt/payment. Final probe: Σ invoice `totalDue` = ৳560,000; receipt allocations = ৳100,000 (all against BLI26110001, whose `totalDue` is still ৳560,000); `Report/DailySales` Σ`totalDue` = **৳560,000**; actual outstanding = **৳460,000**. Only `GET /Outstanding/{partyId}` gives settled figures, one party at a time. |
| **Reproduce** | `POST /p/Report/DailySales {"fromDate":"2020-01-01","toDate":"2026-12-31"}` and sum `totalDue`; compare with `POST /p/Receipt/Search {}` allocations. |
| **Impact** | The Daily sales report overstates receivables by every later receipt (here ৳100,000). Any client trusting `totalDue` does the same. |
| **Required fix** | Either add the settled amount / outstanding to each `SalesEntry` and `PurchaseEntry` row and a settled due to `Report/DailySales`, or provide an `Outstanding/Search` for all parties at once. Document which "due" each report shows. |
| **Acceptance criteria** | After a receipt of X against an invoice: 1. that invoice's row in `SalesEntry/Search` shows X less outstanding; 2. that day's `Report/DailySales` due falls by X (or the docs state it is the original due, and a settled figure is offered elsewhere). Same for purchases and payments. |
| **Frontend** | Invoice and purchase lists already compute the settled due (`salesWithSettlements`, `purchasesWithSettlements` in `src/app/core/lib/pos-api.ts`); the Daily sales report shows the server figure and both user guides explain it. |

## B9 · Medium · Uploaded files are not served (and the URL is ambiguous)

| | |
|---|---|
| **Endpoints** | `POST/PUT /p/ImageGallery` (multipart), `POST /p/ImageGallery/Search`, `POST/PUT /p/Employee` (multipart), `POST /p/Employee/{id}/Documents`; static files under `wwwroot/uploads` |
| **Expected (docs §1550)** | "Saved files land in `wwwroot/uploads` … the client builds the link as `{apiBaseUrl}/uploads/{fileUrl}`", the same for the gallery. |
| **Actual** | Sessions 3–5: for stored files, `http://localhost:1005/uploads/{file}` and `http://localhost:1005/p/uploads/{file}` both returned 404. Final probe: no stored file exists (gallery 0 images, the only employee has no photo, NID or documents), so it cannot be re-tested without an upload; `GET /uploads/` → 404, `GET /p/uploads/` → 405. |
| **Ambiguity** | The docs do not say whether `{apiBaseUrl}` includes the `/p` path base. The frontend will not guess a URL. |
| **Reproduce** | Upload any image through `POST /p/ImageGallery`, take `imageUrl` from `Search`, request both URLs above. |
| **Impact** | Gallery thumbnails, employee photos, NID cards and documents cannot be shown or opened. 4 operations stay "D" in `API_COVERAGE.md`. |
| **Required fix** | Serve `wwwroot/uploads` (static files middleware, and for IIS the matching handler), and state the exact public URL pattern in the docs (with or without `/p`). |
| **Acceptance criteria** | 1. After an upload, `GET {documented base}/uploads/{imageUrl}` → 200 with the right `Content-Type`. 2. Same for an employee photo and a document. 3. The docs give the base URL explicitly. |
| **Frontend** | P2.1 is ready to do once the URL is confirmed: build links from the documented base and add the proxy / `web.config` rule. |

## B12 · Low · Walk-in sales (closed in the frontend)

`POST /p/SalesEntry` with `customerId: null` → 400 `VALIDATION_ERROR` "The request field is required." (session 7,
with no lines so nothing could save). Docs §1170 make `customerId` required. The POS and invoice form now require a
customer and tell shops to register one "Walk-in" customer. Optional for the API: a field-level error message.

---

## Related notes

- **B11 `postBy`:** docs §19 say the server stamps it from the token and ignores the body. Not write-tested.
- **B3:** `SalesEntry/Search` own-invoices scoping for non-admins is part of B10.
- **B5:** a non-admin token carries `Permission_*` claims for every top-level menu, granted or not; `userMenu`
  carries `rootaccess` the same way. The frontend reads only the granted `view/create/edit/delete` keys.
- **Writes are enforced correctly:** no token → 401; a missing grant → 403 "Forbidden. Required permission
  '{action}' on menu '{menu}'."; a guest token cannot write (session 7, bodies that could not save).
