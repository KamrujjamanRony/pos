# Screenshots

Taken 2026-12-01 (session 5) from the production build (`scripts/serve-prod.mjs`, same headers as IIS)
against the **dev API** with its demo data, signed in as the admin, at 1280×800. Names and numbers are demo
or clearly marked test records (QA TEST CUSTOMER, contact 01000000000). No passwords, tokens or real
customer data appear.

| File | Screen | Theme |
|---|---|---|
| dashboard-light.jpg / dashboard-dark.jpg | Dashboard | both |
| pos-cart-light.jpg / pos-cart-dark.jpg | POS terminal with a cart and the Branch picker | both |
| pos-sale-completed-dark.jpg | POS receipt dialog after test sale BLI26120001 | dark |
| sales-invoices-light.jpg / sales-invoices-dark.jpg | Sales invoices list | both |
| invoice-form-overpayment-dark.jpg | New invoice refusing an overpayment | dark |
| stock-light.jpg / stock-dark.jpg | Stock balance | both |
| report-daily-sales-dark.jpg | Daily sales report | dark |
| users-light.jpg | Users & access | light |
| settings-light.jpg | Workspace settings | light |

The sign-in page was not captured: it would have meant signing the admin out.

## Review (session 6, 2026-12-01)

All 13 checked for accuracy and sensitive information.

- **Sensitive data:** no passwords, tokens, keys or real customer data. Visible on purpose: the admin user
  name "Aman" (top bar, Settings, Users "Created by"), demo names (Shanti Diagnostic Centre, Rafiqul Islam),
  the test customer, and on `settings-light.jpg` the production API address (also in `docs/DEPLOYMENT.md`).
  If the guides go outside the company, consider re-taking them with a neutral admin name and blurring the
  API address.
- **Accuracy:** figures match the dev data (BLI26120001 ৳5,760; Outstanding ৳460,000; Daily sales due
  ৳560,000 = B4). Three show details fixed after they were taken; the meaning is unchanged:
  - `sales-invoices-*.jpg`: "1 lines" (now "1 line").
  - `invoice-form-overpayment-dark.jpg`: "1 items on this invoice" (now "1 item") and the Rate box cuts
    3,200 to "320" (now wide enough).
