# BioPro POS

Sales, purchasing, inventory, receivables, loans, expenses and reporting for a hospital
equipment and reagent supplier, built on Angular 22 (standalone, zoneless, signals throughout)
and Tailwind CSS v4. It talks to the live POS API and is kept screen-for-screen identical to
the Next.js build in `../pos-biopro-next`.

## Running it

```bash
npm install
npm start          # http://localhost:4200 — /api is proxied to the POS API (proxy.conf.json)
npm run build      # production bundle in dist/pos-biopro/browser
npm test           # vitest unit tests
```

The browser only ever calls this site's own `/api` path. `ng serve` forwards it through
`proxy.conf.json`; in production IIS forwards it (`public/web.config`, which needs
Application Request Routing with its proxy enabled), so the API's address never reaches the
browser. Sign in with your account, or take the read-only guest token.

## What is in it

| Area          | Screens                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Trading**   | POS terminal, sales invoices (+ editor), sales returns, courier board, purchase entries (+ editor), purchase returns                     |
| **Inventory** | Stock balance, stock ledger, stock transfers, opening stock                                                                              |
| **Catalogue** | Items, categories, units, brands, origins                                                                                                |
| **Parties**   | Customers, customer openings, customer price lists, areas, referral sources, suppliers |
| **Money**     | Receipts, payments, customer ledger, supplier ledger, cash book, cash in hand, bank entry, fund transfers, deposits & withdrawals |
| **Loans**     | Loan vouchers, loan balance, loan ledger, loan parties |
| **Expenses**  | Expense report, expense names, expense heads |
| **Insight**   | Dashboard, daily sales, gross profit, top items, staff & referral performance                                                            |
| **Admin**     | Employees (multipart, with documents), departments, branches, couriers, users & access, menu registry, image gallery, workspace settings |

The **POS terminal** is the fast path: search or scan into the catalogue grid, click to add,
adjust quantities inline, pick a customer, discount by percent or flat amount, settle in cash or
bank, and post — with the invoice number coming straight back from the API.

## Architecture

```
src/app/
  core/lib/       framework-free TypeScript shared with the Next.js build: the transport
                  (api.ts — envelope, errors, token renewal and replay), auth and session,
                  token-refresh, models, response adapters (normalize.ts), the typed endpoint
                  facade (pos-api.ts), session-cached lookups, live refresh, print engine,
                  formatting, toasts and confirmations
  layout/         shell, sidebar, topbar, ⌘K command palette, navigation and access filtering
  shared/         the UI kit — table, modal, combobox, charts, stat tiles, number input, filter bar…
  features/       one folder per module
```

`core/lib` holds plain stores (`createStore`); `watch(store)` turns one into a signal for a
template, and `ListStore` is the loading/rows/error triple every list screen uses. Open screens
re-read their data every 30 seconds while the tab is visible (`live-refresh.ts`), so lists show
what other users post.

Three things keep ~40 screens from turning into ~40 copies of the same file:

- **`CrudEndpoint`** captures the `POST /X`, `POST /X/Search`, `GET|PUT|DELETE /X/{id}` shape
  the API repeats for every resource.
- **`MasterPage`** is one component driven by route `data`, serving Branch, CourierName and
  Department; the other "name only" lists are edited behind a passcode from the screens that use them.
  `CashAccountsPage` and `PartyLedgerPage` do the same trick for their two variants each.
- **`UiTable`** owns sorting, paging, loading, empty states and the row-action slot.

## Printing

Every screen can print, and every print is a PDF if you pick "Save as PDF" in the browser's own
dialog — no export server, no PDF library in the bundle.

- **Reports.** The printer button beside the CSV export on each filter bar prints exactly what is
  on screen: same rows, same filters, plus a letterhead, the filters that produced the rows, the
  headline figures and a totals line. The row shape is shared with the CSV export, so the two can
  never drift apart.
- **Documents.** Sales invoices, purchase entries, credit and debit notes, money receipts, payment
  vouchers, transfer challans and party statements each print as a proper document — parties,
  line items, a totals panel, the amount in words and signature lines. Invoice and purchase
  editors print what is on the form, marked as a proforma until it is posted.
- **Receipts.** The POS terminal prints an 80mm thermal receipt straight after a sale, or the same
  sale as an A4 invoice.

`core/lib/print.ts` composes a standalone HTML document — its own stylesheet, `@page` box and
column alignment, nothing inherited from the app — and `print-service.ts` prints it from a hidden
iframe, so the app keeps its state and no popup is blocked. The letterhead (business name,
address, phone, email, footer note) is editable in **Workspace settings** and stored per browser.

## Design

Semantic colour tokens flip between light and dark on `.dark`, and Tailwind's `@theme` maps
them onto utilities, so components never name a raw colour. Motion is CSS keyframes plus the
Web Animations API — no animation package — and everything collapses under
`prefers-reduced-motion`.

Chart colours come from a categorical palette validated for colour-vision deficiency against
both surfaces (worst adjacent ΔE 9.1 light / 8.4 dark). Donut and meter values are always
direct-labelled, which is also the relief the light-mode contrast warning requires.

Accessibility is treated as a build constraint: visible focus rings, `aria-sort` on sortable
headers, labelled controls, native `<dialog>` for modals (so focus trapping and Escape come
from the platform), live regions for toasts, and no nested interactive elements.

## Testing

`npm test` runs the vitest unit tests (`*.spec.ts` next to the code they cover).
