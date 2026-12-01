# Task backlog

Status: `[x]` done and verified · `[ ]` to do · `[~]` partly done · `[B]` blocked (reason given).
Work top to bottom; a blocked task never stops the ones after it.

## P0: security (branch `p0-security`, commit 682b1e5)
- [x] Grants from `userMenu` only (no `IsSuperAdmin` shortcut)
- [x] `/pos` needs Sales Entry `create`; courier moves need `edit`; one route rule `mayOpenPath`
- [x] CSP + Permissions-Policy in `web.config`; no inline script
- [x] `permissions.spec.ts`

## P1: missing documented workflows (branch `p1-completion`)
- [x] Edit (`PUT`) for Receipt, Payment, Sales Return, Purchase Return, Stock Transfer, Fund Transfer
- [x] Fund transfer print voucher (the only document without one)
- [x] Ctrl+K: preview a document by number (all 11 prefixes) with Edit / Print / Show in list,
      permission-aware Edit, old-document date widening, not-found vs API-error messages, lookup cache
- [x] Lists act on `?q=&from=&open=view|edit|print` (`openFromRoute`)
- [x] Tests: `document-lookup.spec.ts`, `settlement.spec.ts`

## P2: business workflow completion
- [B] P2.1 Image links `{api}/uploads/{file}` + `/uploads` proxy rule (dev proxy and `web.config`). Blocked: the dev API serves no uploads (B9), so it can't be verified.
- [x] P2.2 Customer price list: use `CustomerItemPrice/SaveAll` for a new customer's list (one call instead of one per item)
- [x] P2.3 API/database health indicator from `GET /p/T` (Settings → Connection, with Recheck)
- [x] P2.3b Warning under the top bar when the API or database is down (`core/lib/connection.ts`, `layout/connection-banner.ts`). Policy: no extra requests while healthy; a network failure or 5xx triggers one `GET /T` (bursts share it); only while failing, recheck every 30 s and on `online`; any successful response clears it. Tells offline / API down / database down apart; "Check now" button; announced via `role=status`. Tests: `connection.spec.ts` (6). Browser: page fetch forced to fail → banner + toast; restored → Check now clears it.
- [x] P2.4 Sales invoice list: tell users without admin rights that the list shows only their own invoices (B3)
- [x] P2.5 UI walk-through (dev API, Demo data, cleaned up after): create → list → delete for branches (+rename), customers, suppliers, loan parties, expense heads, cash accounts, items (4 pickers), employees (multipart); all 200. No app defects found.
- [x] P2.6 Sales and purchase invoice editors re-saved with PUT 200 and returned to their lists; invoice print via `open=print`; balances unchanged. Invoice delete not exercised (same transport as the verified deletes; kept the demo data).

## P3: POS and UX polish
- [x] P3.1 POS keyboard flow: F2 or / search, F3 customer, F4 received, F9 or Ctrl+Enter complete, Esc → new sale with focus back in search; shortcut hints under Complete sale; documented in both guides. E2E: a keyboard-only sale (BLI26120001, part paid), then deleted through the list (stock restored).
- [x] P3.2 Filters in the URL for the 9 document lists: `q`, `from`/`to` (both written when either moves), plus `status` (sales, purchases), `type`/`mode` (deposits), `type` (loans). Written with replaceUrl after 300 ms; defaults left out; a reload or shared link restores the view; Ctrl+K links reset unnamed filters so the document shows. Tests: `route-search.spec.ts`.
- [x] P3.3 Responsive: all 46 screens at 768 px and 5 main screens at 375 px have no horizontal overflow. 13 editors, the confirm dialog and the Ctrl+K preview fit at 768 and 375 px. **Fixed:** at phone width every modal was 489 px wide (the grid column grew to the unwrapped subheading), so Save was cut off; the modal, POS receipt and overlay layers now use `grid-cols-1`.
- [x] P3.4 Accessibility pass by in-page inspection (no new dependency): 12 screens + Ctrl+K + sign-in, light and dark. Checked labels, accessible names, duplicate ids, img alt, positive tabindex, text contrast (incl. gradients, opacity), landmarks, h1, focus. **Fixed:** white text on brand/accent/pos/neg fills (2.1–3.3:1) → new `fill-*` tokens (≥5:1) for buttons, chips, avatars, logo; light `faint` 2.7:1 and `pos/neg/warn/info` 2.2–3.6:1, dark `faint` 3.9:1 → all ≥4.5:1; POS had no h1; sign-in had no `main`; toasts now announced through always-present live regions; skip link to main content. After: zero findings. Full axe-core run still needs approval for the dev dependency.

## P4: security, quality and performance
- [x] P4.1 `npm audit`: 2 high in runtime tree (Angular router, SSR-only, not exploitable here) → KNOWN_ISSUES F8; upgrade needs approval
- [x] P4.2 `api.spec.ts`: envelope unwrap, bare payload, success:false at 200, client permission pre-check (no request sent), granted write, network-failure message, shared in-flight reads (7 tests)
- [x] P4.2b Token renewal tests (`core/lib/token-refresh.spec.ts`, 9): 401 → refresh → replay with the rotated pair stored; concurrent 401s share one refresh; early renewal inside 60 s; adopting another tab's rotated tokens without a refresh call; refused refresh ends the session with one notice; 5xx keeps the session; "not allowed" 401 is not renewed; no retry loop; guests never renew
- [x] P4.3 `core/lib/invoice-totals.ts` (`invoiceTotals`, `describeInvoiceProblem`) follows the API rules (per-line rounding, quantity 3 dp, INVALID_DISCOUNT, INVALID_PAYMENT, change at the POS) and is the only totals code in `pos-terminal.ts` and `sales-form.ts`. Both show the problem inline (`role=alert`) and refuse to post it (toast, no request). POS posts `receiveAmount` = amount tendered capped at the payable (change shown); the invoice form refuses overpayment. Tests: 14 unit + 6 component tests on the actual payload (86/86). **Live browser check pending:** devtest01 sees no items (B10) and Aman's sign-in needs the user (see NEXT_SESSION).
- [B] P4.4 Read-only and cashier test users on the dev API. Blocked: needs the user's OK to create accounts.
- [x] P4.5 Bundle and request review (dev API, devtest01): no duplicate requests. Cold loads: POS 18 (one per lookup list), invoice list 2, dashboard 26 (its two `Report/DailySales` calls are this period and the previous one, by design). In-app moves: dashboard → POS 0 requests (lookup cache), invoice form 0; dashboard reports refetch on return and lookup lists revalidate after 30 s (`STALE_MS`), both by design. Build: initial 343 kB raw / 90.9 kB transferred; 67 lazy chunks, largest pos-terminal 8.5 kB transferred. No change needed.

## Final: documentation and release readiness
- [x] D1 User guide in English and Bangla (`docs/USER_GUIDE.en.md`, `docs/USER_GUIDE.bn.md`)
- [x] D2 Admin and cashier workflows (sections 4 and 11 of both guides)
- [x] D3 Deployment guide and readiness checklist (`docs/DEPLOYMENT.md`)
- [B] D4 Screenshots of main screens with Demo data. Blocked: needs an admin sign-in; as devtest01 the POS catalogue is empty and the dashboard mix shows "Unclassified" (B10), which would mislead readers.
- [x] D5 Push project code to GitHub `main` (user-approved): fast-forwarded from `f3ee10f` to `cee828f`.
- [B] D6 Production deployment. Blocked: needs the user's explicit OK, and B1/B2 fixed in the API first.
