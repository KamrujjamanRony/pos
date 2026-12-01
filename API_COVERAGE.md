# API coverage

Source of truth: `D:\IIS\pos\docs\30-11-2026\docs\README.md` and the Postman collection (210 requests, 195 routes).
Service layer: `src/app/core/lib/pos-api.ts` (`posApi.<resource>` is a `CrudEndpoint` with
`search / byId / create / update / remove / byDocumentNo`), plus `api.ts` for multipart and auth calls.

Status: ✅ implemented · ⚠️ partial · ❌ missing · 🚫 blocked by backend · — not needed in a UI.
Verified: **E2E** = run through the UI against the dev API · **API** = run with curl against the dev API ·
**Unit** = automated test with a mocked API · **Load** = screen loads with no API or console errors.

| Module | Endpoints (method) | UI route | Service method | Permission (menu) | Status | Verified | Limitation |
|---|---|---|---|---|---|---|---|
| Authentication | Login, refresh-token, logout, logout-all, guest-token, forgot-password (POST); reset-password (GET) | `/login`, top bar, Settings → Session | `auth.*`, `token-refresh.ts` | none | ✅ (reset-password —, opened from email) | E2E login, refresh; logout-all not clicked | No OTP/TOTP in API |
| Menu | POST, GET `/{id}`, POST Search, PUT, DELETE, GET GenerateTreeData | `/admin/menus`, `/admin/users` | `posApi.menus`, `menuTree` | Menu | ✅ (GET `/{id}` —) | Load | |
| User | POST, POST `/{id}`, POST Search, PUT, DELETE | `/admin/users` | `posApi.users` | User | ✅ (POST `/{id}` —, tree used) | API (PUT) | |
| ImageGallery | POST, GET, GET `/{id}`, POST Search, PUT, DELETE | `/admin/gallery` | `api.post/put` multipart, `posApi.gallery` | Image Gallery | ⚠️ | API (POST, DELETE) | 🚫 images 404 (KNOWN_ISSUES B9) |
| Health `GET /T` | GET | Settings → Connection; banner under the top bar when down (P2.3b) | `posApi.health`, `checkConnection` | none (anonymous) | ✅ | E2E (forced failure in page) | Checked only after a failure |
| ContactMail | POST | `/admin/settings` | `posApi.contactMail` | none | ✅ | not sent (no mail server) | |
| Test | GET `/p/T`, GET `/p`, PUT/DELETE echo | none | none | none | — (used by the health check above) | curl | |
| Branch, CourierName, Department | CRUD | `/admin/branches`, `/admin/couriers`, `/people/departments` | `posApi.branches/couriers/departments` | Branch / Courier Name / Department | ✅ | API create, E2E read-only check | |
| Category, Unit, Origin, Brand | CRUD | lookup manager on `/catalogue/items` | `posApi.categories/units/origins/brands` | same names | ✅ | API create | |
| Area, Referred | CRUD | lookup manager on `/customers/list` | `posApi.areas/referrals` | Area / Referred | ✅ | API create | |
| ItemRegistration | CRUD | `/catalogue/items` | `posApi.items` | Item Registration | ✅ | API create, Load | Non-admin tokens get only their own rows (B10) |
| ItemOpening | CRUD | `/inventory/openings` | `posApi.itemOpenings` | Item Opening | ✅ | API create | |
| CustomerRegistration | CRUD | `/customers/list` | `posApi.customers` | Customer Registration | ✅ | API create | Non-admin tokens get only their own rows (B10) |
| CustomerOpening | CRUD | `/customers/openings` | `posApi.customerOpenings` | Customer Opening | ✅ | API create | |
| CustomerItemPrice | POST, POST SaveAll, POST Search, PATCH, DELETE | `/customers/prices`; applied in POS and invoices | `posApi.customerItemPrices`, `saveCustomerPrices`, `updateCustomerPrices` | Customer Item Price | ✅ (SaveAll for new lists, P2.2) | E2E SaveAll + PATCH 200, agreed rate in POS | Non-admins see only their own rows (B10) |
| SupplierRegistration | CRUD | `/suppliers` | `posApi.suppliers` | Supplier Registration | ✅ | API create | |
| CashInHand, CashAtBank | CRUD (+GET `/{id}` —) | `/cash/in-hand`, `/cash/at-bank` | `posApi.cashAccounts/bankAccounts` | Cash In Hand / Cash At Bank | ✅ | API create | |
| CashBook | POST Balance, Ledger | `/cash/book`, dashboard | `posApi.cashBalance/cashLedger` | Cash And Bank | ✅ | E2E totals matched | |
| FundTransfer | POST, Search, GET `/{id}`, GET ByTransferNo, PUT, DELETE | `/cash/transfers`, Ctrl+K | `posApi.fundTransfers`, `findDocument` | Fund Transfer | ✅ incl. **edit + print (P1)** | E2E PUT 200 | |
| DepositWithdraw | CRUD, GET ByVoucherNo | `/cash/deposits`, `/expenses/report`, Ctrl+K | `posApi.depositWithdrawals` | Deposit Withdraw | ✅ | API create | |
| LoanParty | CRUD | `/loans/parties` | `posApi.loanParties` | Loan Party | ✅ | API create | |
| Loan | CRUD, GET ByVoucherNo, POST Balance, Ledger | `/loans/*`, Ctrl+K | `posApi.loans`, `loanBalance`, `loanLedger` | Loan | ✅ | API create, Load | |
| PurchaseEntry | CRUD, GET `/{id}`, GET ByInvoiceNo | `/purchase/entries` (+`/new`, `/edit`), Ctrl+K | `posApi.purchases`, `purchasesWithSettlements` | Purchase Entry | ✅ | E2E (Ctrl+K → edit page) | `totalDue` frozen (B4, worked around) |
| PurchaseReturn | CRUD, GET ByReturnNo | `/purchase/returns`, Ctrl+K | `posApi.purchaseReturns` | Purchase Return | ✅ incl. **edit (P1)** | E2E PUT 200 | unlinked returns can't be edited in UI (none created by UI) |
| SalesEntry | CRUD, GET `/{id}`, GET ByInvoiceNo, PUT CourierCondition | `/pos`, `/sales/invoices` (+`/new`, `/edit`), `/sales/courier`, Ctrl+K | `posApi.sales`, `salesWithSettlements`, `updateCourierCondition` | Sales Entry (`/pos` needs create) | ✅ | E2E POS sale, list, Ctrl+K | Search scoped to own invoices for non-admins (B3). Totals, discount and payment checks mirror the API rules (`invoiceTotals`, P4.3) |
| SalesReturn | CRUD, GET ByReturnNo | `/sales/returns`, Ctrl+K | `posApi.salesReturns` | Sales Return | ✅ incl. **edit (P1)** | E2E PUT 200, Ctrl+K → edit | as purchase returns |
| Stock | POST Search, Ledger | `/inventory/stock`, `/inventory/ledger`, dashboard | `posApi.stock/stockLedger` | Item (parent) | ✅ | E2E totals matched | |
| StockTransfer | CRUD, GET ByTransferNo | `/inventory/transfers`, Ctrl+K | `posApi.stockTransfers` | Stock Transfer | ✅ incl. **edit (P1)** | E2E PUT 200, Ctrl+K → print | |
| Employee | POST/PUT multipart, Search, DELETE, POST `/{id}/Documents` | `/people/employees` | `api.post/put`, `posApi.employees` | Employee | ⚠️ | API create | 🚫 photo/document links (B9) |
| ExpenseHead, ExpenseName | CRUD | `/expenses/heads`, `/expenses/names` | `posApi.expenseHeads/expenseNames` | Expense Head / Expense Name | ✅ | API create | |
| Receipt | Outstanding, CRUD, GET ByReceiptNo | `/finance/receipts`, Ctrl+K | `posApi.receipts`, `outstandingSales`, `editableAllocations` | Receipt | ✅ incl. **edit (P1)** | E2E PUT 200 (allocations kept), Unit | |
| Payment | Outstanding, CRUD, GET ByPaymentNo | `/finance/payments`, Ctrl+K | `posApi.payments`, `outstandingPurchases` | Payment | ✅ incl. **edit (P1)** | E2E PUT 200 | |
| PartyLedger | CustomerBalance, CustomerLedger, SupplierBalance, SupplierLedger | `/finance/*-ledger` | `posApi.customerBalances/...` | Customer / Supplier (parents) | ✅ | E2E totals matched | |
| Report | DailySales, GrossProfit, TopItems, EmployeeSales, ReferredSales | `/reports/*`, dashboard | `posApi.dailySales/...` | Sales (parent) | ✅ | E2E totals matched | |

**Ctrl+K document lookup** (`core/lib/document-lookup.ts`, `layout/command-palette.ts`): all 11 prefixes
(BLI, SR, PI, PR, ST, FT, DP, WD, LN, RC, PY) via each `By…No` route. Shows a preview, then Edit (with the
document menu's `edit` grant) / Print / Show in list. Verified: Unit (18 tests) + E2E (PI → edit page,
ST → print, SR → edit form, unknown number → message).
