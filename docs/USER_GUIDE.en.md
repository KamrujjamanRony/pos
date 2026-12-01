# BioPro POS: user guide (English)

BioPro POS runs sales, purchasing, stock, money and reports for a hospital equipment and reagent
supplier. It works in any modern browser (Chrome, Edge, Firefox) on desktop, tablet or phone.

> বাংলা সংস্করণ: [`USER_GUIDE.bn.md`](USER_GUIDE.bn.md)

The pictures use demo data. The signed-in user is shown as "Demo Admin" and the server address as
`api.example.com`; your screens show your own name and address.

## 1. Signing in and out

1. Open the BioPro POS address your administrator gave you.
2. Enter your **username** and **password**, then **Sign in**. Forgot it? Type your username and choose
   **Forgot password?**; reset instructions are sent by the server.
3. **Explore as guest** opens a read-only session: you can look, not change anything.
4. Sign out from your name in the top-right corner, or **Settings → Session**. **Sign out of all
   devices** (in the same name menu, for every user) ends every session you have (a lost phone, a shared till); other devices stop within 15 minutes.

You stay signed in while you work: the session renews itself in the background. After a long break you
may be asked to sign in again.

## 2. What you can see and do

Your administrator grants each user, per screen, **view**, **create**, **edit** and **delete**.
- Screens you can't view don't appear in the menu, and opening their address takes you to the Dashboard
  with a "No access" message.
- Buttons you aren't allowed to use (New, Edit, Delete) are hidden.
- The **POS terminal** needs *create* on Sales Entry.
- The server checks every change as well, so a missing permission can never be bypassed.

If you are not an administrator, the **Sales invoices** list shows only the invoices you created (a
note says so). The Dashboard and Reports show company-wide figures.

## 3. Finding anything: Ctrl + K

Press **Ctrl + K** (⌘ K on Mac) anywhere.
- Type a screen name ("receipts", "stock") and press **Enter**.
- Type a **document number** to open it directly. Supported numbers:
  `BLI…` sales invoice, `SR…` sales return, `PI…` purchase, `PR…` purchase return, `ST…` stock transfer,
  `FT…` fund transfer, `DP…` deposit, `WD…` withdrawal, `LN…` loan voucher, `RC…` receipt, `PY…` supplier payment.
  You see a summary (date, party, totals, lines) with **Edit** (if you may), **Print** and **Show in list**.
  **Esc** goes back.

## 4. Cashier workflow: selling at the POS terminal

1. Open **POS Terminal**. Scan a barcode or type an item code or name in the search box; or tap an item card.
   Category chips filter the cards.
2. The cart (**Current sale**) is on the right on a wide screen; on a smaller screen open it with **Review & pay**
   at the bottom. Change quantities with − / +, or remove a line.
3. Check the **Branch**: the stock leaves this branch. Pick it once; this computer remembers it for the next
   sales. Then pick the **Customer** (required: the server refuses a sale without one; for counter sales register
   one customer such as "Walk-in" and pick it). Their agreed rates (customer price list) apply automatically: the line shows
   "agreed rate".
4. Optionally set **Sold by** (employee) and **Referred by**, and a **Discount**: a percent, or a Tk amount after pressing the **%** button next to it (it switches to **৳**).
5. Choose the payment **Mode**: *Cash* or *Bank*, and the **Account**. Enter **Amount received**, or press
   **Exact**. If the customer hands over more than the payable, the POS shows the **change to return** and records
   only the payable as received. Anything not received stays as due on the invoice. (Cash and Bank are the only payment modes the
   system supports.)
6. **Complete sale**. You get the invoice number (`BLI…`), the branch and the totals, with **Print receipt**,
   **A4 invoice**, **Open invoice list** and **New sale**. To print again later, use the printer button on the
   invoice's row in **Sales → Invoices**, or **Ctrl + K** and the invoice number.

![POS terminal with two items in the cart, the Branch picker and the totals](screenshots/pos-cart-light.jpg)

**Worked example** (checked on the test server): 2 × ALT Reagent Kit at ৳3,200 = ৳6,400; discount 10 % =
৳640; payable ৳5,760. The customer hands over ৳6,000: the POS shows **Change to return 240.00** and records
৳5,760 as received, so the invoice shows due ৳0.00.

![Sale completed: invoice number, customer, net, received and due](screenshots/pos-sale-completed-dark.jpg)

**Keyboard shortcuts at the POS** (no mouse needed):

| Key | Does |
|---|---|
| **F2** or **/** | Back to the search box (scan or type; **Enter** adds the first match) |
| **F3** | Customer picker (**Enter** opens it, type to filter, **Enter** chooses) |
| **F4** | Amount received (the amount is selected; just type) |
| **F9** or **Ctrl + Enter** | Complete sale |
| **Enter** on the receipt | Print receipt |
| **Esc** | Close the receipt and start a new sale, or close the cart panel |

On a narrow screen the cart is a panel at the bottom; F3, F4 and F9 open it for you.

The server refuses a sale if the branch doesn't hold enough stock ("insufficient stock"). The POS and the invoice
form check the totals the same way the server does before saving: a discount above the total (or above 100%) is
shown in orange under the totals and the sale is not sent. On the **New invoice** form, receiving more than the net
total is also refused (there is no change there): enter what was actually kept.

## 5. Sales, returns and courier

![Sales invoices list with totals, filters and per-row view and print](screenshots/sales-invoices-light.jpg)

- **Sales → Invoices**: every invoice with date filters, *Carrying a due* / *Fully settled*. The **Due**
  column takes later receipts into account. Open an invoice to view it, **print** it, or **edit** it (the
  whole invoice is re-saved; stock is re-posted).
- **New invoice**: the full-screen form for credit and courier sales (courier, condition, serial numbers).
- **Sales returns → Record a sales return**: pick the original invoice and set the quantities coming back,
  plus any refund. **Edit** a saved return from its row: the invoice stays the same.
- **Courier board**: move parcels between stages (needs *edit* on Sales Entry).

## 6. Purchasing

- **Purchase → New purchase**: supplier, branch, lines (purchase price, optional sales price, quantity),
  discount, amount paid and account. Saving puts the stock on the shelf and updates each item's latest
  purchase price (and its sales price, when you enter one).
- **Purchase returns**: pick the goods receipt, set what goes back, cash recovered. Editable afterwards.

## 7. Stock

- **Stock balance**: opening, in, out and balance per item, by branch and "as on" date, with value at cost.
- **Stock ledger**: every movement in document order.
- **Stock transfers**: move items between branches; **edit** or **print the challan** from the row.
- **Opening stock**: starting quantities per branch.

![Stock balance: opening, in, out, balance and value at cost per item](screenshots/stock-light.jpg)

## 8. Money

- **Receipts** (from customers) and **Payments** (to suppliers): choose the party; their open invoices
  appear; type an amount and **Auto-allocate** or set each line. Anything not allocated is kept *on
  account* (an advance). **Edit** keeps the party and shows this voucher's own allocations.
- **Customer / Supplier ledger**: balances, and a statement per party.
- **Cash book**: what every document did to each cash and bank account.
- **Cash in hand / Bank entry**: the accounts and their opening balances.
- **Fund transfers**: cash ↔ bank; **edit** or **print** from the row.
- **Deposits & withdrawals**: capital in, expenses and drawings out (a withdrawal can be filed to an expense).

## 9. Loans and expenses

- **Loans → Vouchers**: loan taken, repaid, given, collected; **Balance** and **Ledger** per party.
- **Expenses**: heads (e.g. Utilities) and names (e.g. Electricity bill); the **Expense report** groups withdrawals.

## 10. Reports and dashboard

Dashboard: net sales, gross profit, receivables, cash & bank, sales by day, category mix, best sellers,
reorder watchlist. Reports: daily sales, gross profit, top items, staff & referral. Every list and report has
**Export to CSV** and **Print / PDF**.

![Dashboard with net sales, gross profit, receivables, cash and bank, and charts](screenshots/dashboard-light.jpg)

> The **Daily sales** report's "Still due" comes straight from the server and does not subtract later
> receipts (known server issue B4). For what a customer still owes, use **Sales → Invoices** (its Due column
> and Outstanding total do subtract receipts) or the **Customer ledger**.

## 11. Administrator workflow

1. **Administration → Menu registry**: the screens the API knows; keep them active.
2. **Users & access → New user**: username, password, active. Tick the screens and, per screen, view /
   create / edit / delete. A cashier typically needs *Sales Entry* view + create (and Sales Return if
   they take returns). A read-only auditor gets *view* only.
3. **Basic Setup**: branches, couriers, departments, categories, units, brands, origins, areas, referral sources.
4. **Items, customers, suppliers**: register them before trading; set customer price lists if you agree rates.
   Register one customer named "Walk-in" for counter sales to buyers without an account: every sale needs a customer.
5. **Cash in hand / Bank entry**: create accounts with opening balances before taking money.
6. **Settings**: theme, connection status (**API and database OK**), and the **print letterhead** (business
   name, address, phone) that heads every printed document.
   The Connection card shows the API address this build was made for; the web server decides where `/api`
   really goes, so on a test server it can name the live address while requests go elsewhere.

![Users & access: who can sign in and which screens they get](screenshots/users-light.jpg)
![Workspace settings: theme, connection status and the print letterhead](screenshots/settings-light.jpg)

## 12. Printing

Every **Print** opens the browser's print dialog. Choose a printer, or **Save as PDF**. Receipts fit thermal
printers; invoices and vouchers print on A4.

## 13. When something goes wrong

| Message | What it means |
|---|---|
| No access | Your account lacks the permission for that screen. Ask the administrator. |
| You do not have *edit* permission on … | The action needs a permission you don't have. |
| Insufficient stock | The branch doesn't hold enough of an item. |
| Cannot reach the server | Network or API down. An orange bar under the top bar says whether you are offline, the server is not answering, or its database is down; it checks again every 30 seconds (or press **Check now**) and disappears by itself once the server answers. Nothing can be saved meanwhile. |
| The discount is more than the invoice total | Lower the discount (a percent can be at most 100). |
| The amount received is more than the net total | Invoice form only: enter the amount actually received. |
| Your session has expired | Sign in again. |
| No sales invoice has this number | The number typed in Ctrl+K doesn't exist. |
| Choose a customer | The POS or invoice has no customer. Every sale needs one; pick your "Walk-in" customer for counter sales. |
| Discard this draft? | You are leaving a new invoice or purchase with lines that were not posted. **Keep editing** stays; **Discard** throws the draft away. |
| No items to sell (POS) | The catalogue came back empty. For accounts without super-admin rights the server currently shows only items that account registered (a known server issue, B10), so a cashier may see an empty catalogue and customer list. Ask the administrator; this needs a server fix, not a different setting in the app. |
