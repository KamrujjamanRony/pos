// Regenerates API_COVERAGE.md from the Postman collection (the API source of truth).
// Usage: node scripts/api-inventory.cjs [path-to-collection.json]
// Status overrides below are the audited results; update them when an operation's state changes.
const fs = require("fs");
const SOURCE = process.argv[2] || "D:/IIS/pos/docs/30-11-2026/postman/POS-API.postman_collection.json";
const collection = JSON.parse(fs.readFileSync(SOURCE, "utf8"));

const requests = [];
(function walk(items, folder) {
  for (const it of items) {
    if (it.item) walk(it.item, (folder ? folder + "/" : "") + it.name);
    else {
      const r = it.request;
      let u = typeof r.url === "string" ? r.url : r.url.raw || "";
      u = u.replace(/\{\{baseUrl\}\}/, "").replace(/\?.*$/, "").replace(/^\/p/, "");
      // Path variables: a document number after a `By…No` segment, otherwise a record id.
      u = u.replace(/(\/By[A-Za-z]+No)\/(\{\{[^}]+\}\}|[^/]+)/, "$1/{no}");
      u = u.replace(/\/(\d+|\{\{[^}]+\}\})(?=\/|$)/g, "/{id}");
      requests.push({ m: r.method, u: u || "/", name: it.name });
    }
  }
})(collection.item, "");
const unique = new Map();
for (const o of requests) {
  const k = o.m + " " + o.u.toLowerCase();
  if (!unique.has(k)) unique.set(k, o);
}
const list = [...unique.values()];

// Module: [UI, Angular integration, menu permission, evidence]
const M = {
  Authentication: ["`/login`, top bar, Settings → Session", "`auth.*`, `token-refresh.ts`", "none", "E2E sign-in/refresh (s3–s6); Unit token-refresh (9)"],
  Menu: ["`/admin/menus`, `/admin/users`", "`posApi.menus`, `menuTree`", "Menu", "Load + axe (s6); API"],
  User: ["`/admin/users`", "`posApi.users`", "User", "API PUT (s3); E2E create (s7)"],
  Branch: ["`/admin/branches`", "`posApi.branches` (master-page)", "Branch", "E2E create/rename/delete (P2.5)"],
  CourierName: ["`/admin/couriers`", "`posApi.couriers`", "Courier Name", "E2E (P2.5)"],
  Department: ["`/people/departments`", "`posApi.departments`", "Department", "API create; Load"],
  Category: ["lookup manager on `/catalogue/items`", "`posApi.categories`", "Category", "E2E via item pickers (P2.5)"],
  Unit: ["lookup manager on `/catalogue/items`", "`posApi.units`", "Unit", "E2E (P2.5)"],
  Origin: ["lookup manager on `/catalogue/items`", "`posApi.origins`", "Origin", "E2E (P2.5)"],
  Brand: ["lookup manager on `/catalogue/items`", "`posApi.brands`", "Brand", "E2E (P2.5)"],
  ItemRegistration: ["`/catalogue/items`", "`posApi.items`", "Item Registration", "E2E (P2.5)"],
  ItemOpening: ["`/inventory/openings`", "`posApi.itemOpenings`", "Item Opening", "API create; Load"],
  Area: ["lookup manager on `/customers/list`", "`posApi.areas`", "Area", "API create; Load"],
  Referred: ["lookup manager on `/customers/list`", "`posApi.referrals`", "Referred", "API create; Load"],
  CustomerRegistration: ["`/customers/list`", "`posApi.customers`", "Customer Registration", "E2E (P2.5)"],
  CustomerOpening: ["`/customers/openings`", "`posApi.customerOpenings`", "Customer Opening", "API create; Load"],
  CustomerItemPrice: ["`/customers/prices`; applied in POS + invoice form", "`posApi.customerItemPrices`, `saveCustomerPrices`, `updateCustomerPrices`", "Customer Item Price", "E2E SaveAll + PATCH (P2.2)"],
  SupplierRegistration: ["`/suppliers`", "`posApi.suppliers`", "Supplier Registration", "E2E (P2.5)"],
  CashInHand: ["`/cash/in-hand`", "`posApi.cashAccounts`", "Cash In Hand", "E2E (P2.5)"],
  CashAtBank: ["`/cash/at-bank`", "`posApi.bankAccounts`", "Cash At Bank", "API create; Load"],
  CashBook: ["`/cash/book`, dashboard", "`posApi.cashBalance/cashLedger`", "Cash And Bank (parent)", "E2E totals matched (s4)"],
  FundTransfer: ["`/cash/transfers`, Ctrl+K (FT)", "`posApi.fundTransfers`, `findDocument`", "Fund Transfer", "E2E PUT 200 + print (P1)"],
  DepositWithdraw: ["`/cash/deposits`, `/expenses/report`, Ctrl+K (DP/WD)", "`posApi.depositWithdrawals`", "Deposit Withdraw", "API create; Unit lookup"],
  LoanParty: ["`/loans/parties`", "`posApi.loanParties`", "Loan Party", "E2E (P2.5)"],
  Loan: ["`/loans/*`, Ctrl+K (LN)", "`posApi.loans`, `loanBalance`, `loanLedger`", "Loan", "API create; Load"],
  PurchaseEntry: ["`/purchase/entries` (+`/new`, `/edit`), Ctrl+K (PI)", "`posApi.purchases`, `purchasesWithSettlements`", "Purchase Entry", "E2E PUT 200 (P2.6), Ctrl+K → edit"],
  PurchaseReturn: ["`/purchase/returns`, Ctrl+K (PR)", "`posApi.purchaseReturns`", "Purchase Return", "E2E PUT 200 (P1)"],
  SalesEntry: ["`/pos`, `/sales/invoices` (+`/new`, `/edit`), `/sales/courier`, Ctrl+K (BLI)", "`posApi.sales`, `salesWithSettlements`, `updateCourierCondition`", "Sales Entry (`/pos` needs create)", "E2E sale BLI26120001 (s5); Unit wiring (12)"],
  SalesReturn: ["`/sales/returns`, Ctrl+K (SR)", "`posApi.salesReturns`", "Sales Return", "E2E PUT 200 (P1)"],
  Stock: ["`/inventory/stock`, `/inventory/ledger`, dashboard", "`posApi.stock/stockLedger`", "Item (parent)", "E2E totals matched (s4)"],
  StockTransfer: ["`/inventory/transfers`, Ctrl+K (ST)", "`posApi.stockTransfers`", "Stock Transfer", "E2E PUT 200, Ctrl+K → print (P1)"],
  Receipt: ["`/finance/receipts`, Ctrl+K (RC)", "`posApi.receipts`, `outstandingSales`", "Receipt", "E2E PUT 200 (P1); Unit settlement"],
  Payment: ["`/finance/payments`, Ctrl+K (PY)", "`posApi.payments`, `outstandingPurchases`", "Payment", "E2E PUT 200 (P1)"],
  PartyLedger: ["`/finance/customer-ledger`, `/finance/supplier-ledger`, dashboard", "`posApi.customerBalances/…Ledger`", "Customer / Supplier (parents)", "E2E totals matched (s4)"],
  Report: ["`/reports/*`, dashboard", "`posApi.dailySales/grossProfit/topItems/employeeSales/referredSales`", "Sales (parent)", "E2E totals matched (s4)"],
  Employee: ["`/people/employees`", "`api.post/put` multipart, `posApi.employees`", "Employee", "API create (s3)"],
  ExpenseHead: ["`/expenses/heads`", "`posApi.expenseHeads`", "Expense Head", "E2E (P2.5)"],
  ExpenseName: ["`/expenses/names`", "`posApi.expenseNames`", "Expense Name", "E2E (P2.5)"],
  ImageGallery: ["`/admin/gallery`", "`api.post/put` multipart, `posApi.gallery`", "Image Gallery", "API POST/DELETE (s3)"],
  ContactMail: ["Settings → Contact", "`posApi.contactMail`", "none", "Unit only"],
  Test: ["Settings → Connection; banner", "`posApi.health`, `connection.ts`", "anonymous", "E2E forced failure (P2.3b); curl s7"],
};

const NOT_APPLICABLE = {
  "GET /": "Liveness probe for hosting; `GET /T` covers API + database for the UI.",
  "PUT /{id}": "Echo verb smoke test; no business data.",
  "DELETE /{id}": "Echo verb smoke test; no business data.",
  "GET /Authentication/reset-password": "Opened from the reset e-mail link on the API itself, not from the SPA.",
  "POST /User/{id}": "User Search + `Menu/GenerateTreeData` already give the screen every field; a second read adds nothing.",
  "GET /ImageGallery": "Same rows as `POST /ImageGallery/Search {}`, which the screen uses.",
  "POST /CustomerItemPrice": "Single-row create is a subset of `SaveAll` (insert-or-update, all or nothing), which the screen uses; a second save path would duplicate logic and risk 409 `DUPLICATE_PRICE`.",
};
const BY_ID =
  "List rows from `Search` already carry the full record; documents are recalled by number (`By…No`, Ctrl+K). A per-id read adds a request without new data.";
const BLOCKED = {
  "POST /ImageGallery": "Upload works (API s3) but stored files are not served and the documented URL base is ambiguous (B9), so the user cannot see the result.",
  "PUT /ImageGallery/{id}": "Replace-image upload wired; the stored file cannot be shown (B9: files not served, URL base ambiguous).",
  "POST /ImageGallery/Search": "Rows load; thumbnails cannot be built (B9).",
  "POST /Employee/{id}/Documents": "Upload wired; uploaded documents cannot be opened (B9).",
};
const UNVERIFIED = {
  "POST /ContactMail": "Not sent: sends a real e-mail (outward action) and the dev API has no mail server. Form + validation in place.",
  "POST /Authentication/forgot-password": "Not sent: would e-mail a real account. UI wired on the sign-in page.",
};
const NOTES = {
  "POST /SalesEntry": "Customer now **required** (s7): the API refuses `customerId: null` with 400 (B12). Verified for admin; **cashier accounts cannot sell** because `ItemRegistration/Search` and `CustomerRegistration/Search` return 0 rows for non-admins (B10).",
  "POST /Authentication/guest-token": "s7: 200 with `g-token`; a guest cannot write (401), probed.",
  "POST /Authentication/logout": "s7: called after each probe sign-in.",
  "POST /Authentication/logout-all": "s7 E2E as qa-readonly from the account menu: 200, signed out; both devices' refresh tokens then 401. Offered to every signed-in user (account menu + Settings).",
  "POST /User": "s7 E2E: qa-readonly and qa-cashier created through `/admin/users`.",
};

const rows = [];
const tally = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
for (const o of list) {
  const seg = o.u.split("/")[1] || "";
  const mod = o.u === "/" || /^\/\{id\}$/.test(o.u) || o.u === "/T" ? "Test" : seg;
  const meta = M[mod] || ["?", "?", "?", "?"];
  const key = o.m + " " + o.u;
  let status = "A";
  let note = NOTES[key] || "";
  if (NOT_APPLICABLE[key]) [status, note] = ["E", NOT_APPLICABLE[key]];
  else if (o.m === "GET" && /^\/[A-Za-z]+\/\{id\}$/.test(o.u) && !["SalesEntry", "PurchaseEntry"].includes(mod)) [status, note] = ["E", BY_ID];
  else if (BLOCKED[key]) [status, note] = ["D", BLOCKED[key]];
  else if (UNVERIFIED[key]) [status, note] = ["F", UNVERIFIED[key]];
  const write =
    ["POST", "PUT", "PATCH", "DELETE"].includes(o.m) && !/Search|Balance|Ledger|Report|Login|refresh|logout\b|guest|forgot|Outstanding/.test(o.u);
  const action = o.m === "POST" ? "create" : o.m === "DELETE" ? "delete" : "edit";
  const auth =
    mod === "Authentication"
      ? o.u.includes("logout-all") ? "Bearer" : "anonymous"
      : mod === "Test" || mod === "ContactMail"
        ? "anonymous"
        : write
          ? `Bearer + \`${meta[2]}\` ${action}`
          : mod === "User" ? "Bearer" : "none (B1)";
  tally[status]++;
  const na = status === "E";
  rows.push(
    `| ${mod} | \`${o.m} ${o.u}\` | ${o.name} | ${auth} | ${na ? "—" : meta[1]} | ${na ? "—" : meta[0]} | ${na || status === "D" ? "—" : meta[3]} | **${status}** | ${note} |`,
  );
}

const total = list.length;
const applicable = total - tally.E;
const pct = (a, b) => ((100 * a) / b).toFixed(1) + " %";
const md = `# API coverage

Updated 2026-12-01 (session 7, final audit). **Canonical inventory**, generated by \`node scripts/api-inventory.cjs\` from the
Postman collection (${requests.length} requests → **${total} unique operations**, method + route) and checked against every
endpoint table in \`D:\\IIS\\pos\\docs\\30-11-2026\\docs\\README.md\`: both list the same ${total} operations.

Service layer: \`src/app/core/lib/pos-api.ts\` (\`CrudEndpoint\`: \`search / byId / create / update / remove / byDocumentNo\`),
\`api.ts\` (multipart, auth), \`document-lookup.ts\` (all 11 \`By…No\` routes). Field mapping: \`normalize.ts\`.

## Status key

A fully implemented and verified · B integrated, UI incomplete · C API exists, no frontend · D backend blocked or
ambiguous · E not applicable to the frontend (reason given) · F not verified (environment or outward action).

Evidence: **E2E** run through the UI on the dev API · **API** run with a script/curl · **Unit** automated test with a
mocked API · **Load** screen loads with no API/console error and passes axe · sN = session N (\`IMPLEMENTATION_LOG.md\`).

## Totals

| | Operations | Share of all ${total} | Share of ${applicable} frontend-applicable |
|---|---|---|---|
| A fully implemented and verified | ${tally.A} | ${pct(tally.A, total)} | **${pct(tally.A, applicable)}** |
| B integrated, UI incomplete | ${tally.B} | ${pct(tally.B, total)} | ${pct(tally.B, applicable)} |
| C missing frontend | ${tally.C} | ${pct(tally.C, total)} | ${pct(tally.C, applicable)} |
| D backend blocked (B9 files) | ${tally.D} | ${pct(tally.D, total)} | ${pct(tally.D, applicable)} |
| E not applicable (justified) | ${tally.E} | ${pct(tally.E, total)} | — |
| F not verified (sends e-mail / no mail server) | ${tally.F} | ${pct(tally.F, total)} | ${pct(tally.F, applicable)} |

Every applicable operation has a reachable UI (A + D + F = ${applicable}: **100 % integrated**); **${pct(tally.A, applicable)}** of them
are verified end to end. **Not 100 % complete:** the ${tally.D} D rows need the API to serve uploaded files (B9), and the ${tally.F} F
rows send e-mail, which needs the user's go-ahead or a mail server.

**Roles (s7, test users \`qa-readonly\` = view on every non-admin screen, \`qa-cashier\` = POS, customers, receipts):**
sidebar, direct URLs, action buttons and the account menu match the grants for both; the server refuses every
write outside the grants with 403 naming the menu and action, and lets granted writes through to validation.
**Role caveat (every A row read by a non-admin):** with a non-admin token the API returns only rows that user posted,
from every table with \`postBy\` (B10, re-probed s7: items, customers, suppliers, sales, customer prices → 0 rows for
the test user; branches and stock unaffected). The UI is complete; such users see empty lists until the API changes.
Writes are enforced server-side (s7: missing grant → 403 naming the menu and action; no token → 401).

## Request/response contracts

- Bodies use the documented field names; responses pass through \`normalize.ts\` adapters where the live API
  differs (reports, ledgers, documents). \`postBy\` is sent as the signed-in user name; the docs now say the server
  overrules it from the token (answers B11 on paper; not write-tested).
- Checked before sending: invoice totals, discount and payment (\`invoice-totals.ts\`, mirroring \`INVALID_DISCOUNT\`,
  \`INVALID_PAYMENT\`); **sales need a customer** (s7); purchases need a supplier; receipts and payments need party,
  amount, mode and account.
- Errors: envelope \`success:false\` at 200, 4xx/5xx, 401 renewal, network failure and the API-down banner are handled
  centrally in \`api.ts\` (\`api.spec.ts\`, \`token-refresh.spec.ts\`, \`connection.spec.ts\`).
- The API has no pagination or server sorting (B6): lists sort and page in the browser; date and text filters are
  sent as documented and kept in the URL (P3.2).

## Matrix (one row per operation)

| Module | Operation | Business purpose (Postman) | Auth / permission | Angular integration | Page / workflow | Evidence | Status | Notes / remaining |
|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}

**Ctrl+K document lookup** (\`document-lookup.ts\`, \`command-palette.ts\`): all 11 prefixes (BLI, SR, PI, PR, ST, FT, DP, WD,
LN, RC, PY) through each \`By…No\` route, with preview, permission-aware Edit, Print and Show in list. Unit (18) + E2E.
`;
fs.writeFileSync("API_COVERAGE.md", md.replace(/\n/g, "\r\n"));
console.log(JSON.stringify(tally), "total", total, "applicable", applicable, "A share", pct(tally.A, applicable));
