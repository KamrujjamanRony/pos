# Screenshots

Retaken 2026-12-01 (session 6, cleanup pass) from the current production build (`scripts/serve-prod.mjs`,
same headers as IIS) against the **dev API** demo data, at 1280×800, saved at 800×500. Names and numbers are
demo records or clearly marked test records (QA TEST CUSTOMER, contact 01000000000).

| File | Screen | Theme |
|---|---|---|
| dashboard-light.jpg / dashboard-dark.jpg | Dashboard | both |
| pos-cart-light.jpg / pos-cart-dark.jpg | POS terminal with a cart and the Branch picker | both |
| pos-sale-completed-dark.jpg | POS receipt dialog for test sale BLI26120001 (now with the Branch row) | dark |
| sales-invoices-light.jpg / sales-invoices-dark.jpg | Sales invoices list | both |
| invoice-form-overpayment-dark.jpg | New invoice refusing an overpayment | dark |
| stock-light.jpg / stock-dark.jpg | Stock balance | both |
| report-daily-sales-dark.jpg | Daily sales report | dark |
| users-light.jpg | Users & access | light |
| settings-light.jpg | Workspace settings | light |

The sign-in page is not included.

## What was changed for the pictures (display only)

Nothing in the application or the database was changed to take them.

- **Administrator name:** the signed-in admin's real user name was replaced on screen by **"Demo Admin"**
  (initials "DA") just before each capture, in the top bar, Settings → Connection, the Contact form and the
  Users list "Created by" column. The account itself is unchanged.
- **API address:** Settings → Connection shows `https://api.example.com/p` in place of the production
  address.
- **Receipt dialog** (`pos-sale-completed-dark.jpg`): no sale was posted. The cart was set up exactly like
  BLI26120001 (2 × ALT Reagent Kit, 10 % discount, ৳6,000 tendered, Chattogram Branch, QA TEST CUSTOMER),
  and the browser answered **Complete sale** with the stored BLI26120001 record instead of sending it. All
  other write requests were blocked during the session; none reached the API.
- **Overpayment form:** an unsaved draft, discarded afterwards.
- Theme and POS branch preferences of the browser were restored afterwards.

## Review (2026-12-01)

All 13 checked after capture.

- **Personal or sensitive data:** none. No real user name, password, token, key, production address or
  real customer. Remaining names are the fictional demo dataset (Shanti Diagnostic Centre, Rafiqul Islam),
  the test user name `devtest01` and the marked test customer.
- **Accuracy:** matches the current UI ("1 line", "1 item on this invoice", full Rate value, Branch row in the
  receipt) and the dev data (BLI26120001 ৳5,760; Outstanding ৳460,000; Daily sales due ৳560,000 = known
  server issue B4).
- `invoice-form-overpayment-dark.jpg`: at 1280 px with the sidebar open, the line table scrolls slightly
  sideways (the remove button sits just out of view). That is the current behaviour (KNOWN_ISSUES F22).
