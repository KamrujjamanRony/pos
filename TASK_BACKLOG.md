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
- [B] P2.1 Image links `{api}/uploads/{file}` + `/uploads` proxy rule. Blocked by B9: files are not served and the docs do not say whether the base includes `/p`; the frontend will not guess a URL.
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
- [x] P4.4 Test users on the dev API (user's OK, session 7): `qa-readonly` (view on every non-admin screen) and `qa-cashier` (POS: Sales Entry + Sales Return + Customer Registration + Receipt create; Branch, Item Registration, Cash In Hand view). Created through `/admin/users`; credentials only in `.claude/dev-test-users.local.json` (git-ignored).
- [x] P4.5 Bundle and request review (dev API, devtest01): no duplicate requests. Cold loads: POS 18 (one per lookup list), invoice list 2, dashboard 26 (its two `Report/DailySales` calls are this period and the previous one, by design). In-app moves: dashboard → POS 0 requests (lookup cache), invoice form 0; dashboard reports refetch on return and lookup lists revalidate after 30 s (`STALE_MS`), both by design. Build: initial 343 kB raw / 90.9 kB transferred; 67 lazy chunks, largest pos-terminal 8.5 kB transferred. No change needed.

## P5: session 5 (2026-12-01): investigation, audits, fixes
- [x] B10 investigated on the dev API (counts only, no secrets): non-admin tokens get only rows they posted from every table with `postBy`; explicit filters overridden; anonymous sees all. Classified: undocumented server row-level rule (not a frontend, menu or branch issue). Handover: `docs/BACKEND-HANDOVER.md`. Stays open until the API changes and a non-admin sees the catalogue.
- [x] POS "No items to sell" empty state (was "Nothing matches that search"), with the B10 explanation for non-admins. `pos-terminal.empty.spec.ts`; browser-checked.
- [x] F12 role label: sessions saved before F9 relabelled on restore (`withCurrentRoleLabel`, `session.spec.ts`); browser: devtest01 now "User".
- [x] S7 sign-in `returnUrl` refuses `//host` and `/\host` (`safeReturnUrl`, `login.spec.ts`).
- [x] S8 `postBy` no longer falls back to a real user name.
- [x] axe-core 4.14.1 added (dev only) + `npm run a11y:stage`; 0 violations on reachable screens, light and dark. Fixed: label-in-name (logo link, account button), combobox clear target 24 px, Ctrl+K selected-row contrast, Ctrl+K focus return (`layout-state.spec.ts`).
- [x] `SECURITY_AUDIT.md`, `ACCESSIBILITY_AUDIT.md`, `PERFORMANCE_AUDIT.md`, `FINAL_QA_REPORT.md`, `RELEASE_READINESS.md` (incl. F8 upgrade plan), `docs/BACKEND-HANDOVER.md`; HSTS step in `docs/DEPLOYMENT.md`; guides EN/BN gained the "No items to sell" row.
- [x] P4.3 live POS sale (admin, dev API): BLI26120001 for QA TEST CUSTOMER; payload `receiveAmount` = payable 5,760 on 6,000 tendered, change 240 shown; 150 % discount and invoice-form overpayment refused with no request; receipt, A4 and list reprint correct. See `FINAL_QA_REPORT.md`.
- [x] P5.2 (P1) **POS branch**: the POS posted `branches[0]` (alphabetical → Chattogram). Branch picker, remembered per workstation; receipt dialog names the branch; tests (2). `db6011f`.
- [x] P5.3 "Change to return −0.00" on exact payment → 0.00; test.
- [x] P5.4 axe sweep of all 46 routes as admin, light + dark: 4 screens fixed (POS cart region, courier button name, staff report list, employee cards). 0 violations. `ce74734`.
- [x] D4 screenshots: 13 in `docs/screenshots/` (index README), linked from both guides with the worked POS example.
- [x] P5.5 (P3) New invoice / new purchase: leaving with unposted lines asks "Discard this draft?" (`confirmLeave`, test); "1 items" wording. `ca13e16`.
- [x] P5.6 Walk-in sales (B12): session 7 confirmed the API refuses `customerId: null`; a customer is now required (P7.3).
- [x] P5.7 Test sale BLI26120001 and the QA TEST customer: **kept in the dev DB on the user's decision (2026-12-01)**. Do not delete unless asked.
- [~] P5.1 (P3) Screen-reader and 200 % zoom: **zoom done** (session 6: 46 routes at 200 % and 400 %, pass).
      Screen-reader **exposure** done (accessibility tree, live regions; 3 fixes). Left: a person listening with
      NVDA/JAWS (not installed here; manual).

## P6: session 6 (2026-12-01): remaining frontend verification
- [x] P6.1 Sign-in axe re-scan on a separate origin (admin stayed signed in): 0 violations. Fixed: `ui-field`
      errors/hints linked via `aria-describedby` (all forms); empty sign-in submit focuses the first invalid field.
- [x] P6.2 Screen-reader exposure: page-name announcement on in-app navigation; POS add-to-cart announcement;
      loading bar `aria-hidden`. Dialog, Ctrl+K and toast semantics verified.
- [x] P6.3 Zoom/reflow: 46 routes + sign-in at 640×450 and 320×256: no horizontal scroll, nothing off-screen.
- [x] P6.4 46 routes re-checked on the final build (axe 0 light + dark, `h1`, no failed request); edit invoice and
      edit purchase scanned for the first time (0). Fixed: editor Rate box cut "3200" to "320"; "1 line"/"1 unit".
- [x] P6.5 13 screenshots reviewed (no secrets; notes in `docs/screenshots/README.md`); EN/BN guides checked
      against the code; step 4.2 corrected in both.
- [x] P6.6 Backlog reviewed: nothing safe and unblocked left (see "What is left" in `NEXT_SESSION.md`).
- [x] P6.7 `docs/BACKEND-HANDOVER.md` consolidated for B1, B2, B10, B4, B12 (impact, wanted fix, acceptance test).
- [x] P6.8 Tests 119/119, build OK, local commits; kept test data confirmed present.
- [x] P6.9 Screenshot cleanup: all 13 retaken without personal data ("Demo Admin", `api.example.com`,
      display only; no sale posted). Content-area overflow found and fixed in 4 places (`319549c`); reflow
      re-verified on `<main>`. Open: F22 (line table scrolls ~50 px at exactly 1280 px with the sidebar open).

## P7: session 7 (2026-12-01): API coverage audit
- [x] P7.1 Canonical API inventory: 195 unique operations from Postman (210 requests), cross-checked with every
      endpoint table in the docs (same set). Generator: `node scripts/api-inventory.cjs` → `API_COVERAGE.md`.
- [x] P7.2 Per-operation audit against the service layer and screens: A 169, D 4 (B9 files), E 19 (justified),
      F 3 (e-mail / revoke all sessions), B 0, C 0. 96.0 % of the 176 applicable operations verified; 100 % integrated.
      After P7.7: A 170, F 2 → 96.6 %.
- [x] P7.3 B12 fix: POS and invoice form require a customer (`CUSTOMER_REQUIRED`), focus the picker, send nothing;
      guides EN/BN; 3 tests (122/122). Browser: both screens refuse with no request (page write guard); axe 0.
- [x] P7.4 Backend recheck (read-only probes): B1, B2, B4, B10 still open; B12 confirmed; B11 answered by the docs;
      B9 unverifiable (no stored file); writes enforced (401/403); a guest token cannot write.
- [B] P7.5 F rows: **logout-all done** (P7.7). Left open by the user's decision (2026-12-01): ContactMail, forgot-password — they send real e-mail; need the
      user's OK and a mail server on the dev API.
- [x] P7.6 Role E2E with both test users (browser on 127.0.0.1:4400 + API probe). Sidebar, direct URLs (/pos, /admin/*,
      /purchase/*, …/new), action buttons and account menu match the grants; server: 403 naming menu + action outside
      the grants, granted writes reach validation (bodies that could not save). **Cashier cannot sell: B10** hides
      every item (POS "No items to sell"), customer, invoice and receipt from non-admins. Stays open on the API side.
- [x] P7.7 Found by P7.6 and fixed: the account menu offered **Workspace settings** and **Users & access** to users the
      route guard turns away; non-admins had no way to **Sign out of all devices** (Settings needs the Admin menu,
      the API needs only a token). Menu links now use `mayOpenPath`; "Sign out of all devices" is in the account
      menu for every non-guest; one shared `auth.confirmLogoutAll()` (Settings uses it too). Tests `auth.spec.ts` (3)
      → 125/125. Browser: read-only menu shows only the two sign-out items, admin unchanged, axe 0; logout-all run
      as qa-readonly → 200 and signed out; API: both devices' refresh tokens then 401.

- [x] P7.8 Final evidence-based audit: all 195 matrix rows checked by script (each has a status; every non-E row a
      page/workflow; every E/D/F row a reason). Fresh anonymous read-only probe (no sign-in, no writes): B1, B4 open;
      B9 not re-testable (no stored file); kept records unchanged. `docs/BACKEND-HANDOVER.md` rewritten per blocker
      (endpoint, expected, actual, reproduce, evidence, impact, fix, acceptance criteria) incl. the exact reason
      cashier sales fail (B10). Remaining frontend: none that is safe and unblocked (P2.1 waits for B9's URL).
- [x] P7.9 F22 fixed: invoice and purchase line tables no longer scroll sideways at 1280 px with the sidebar open
      (tighter cell padding, "No." line-number header with a screen-reader label, item column 11/10 rem). Browser:
      0 px overflow, Rate/Cost values fit, remove button in view, axe 0; 1024 and 768 px unchanged (no overflow).

- [x] P7.10 F8 done (session 7, branch `f8-angular-update`): `@angular/*`, `@angular/build`, `@angular/cli` 22.1.x → **22.3.0** with the user's OK. `npx ng update @angular/core@22 @angular/cli@22`
      (optional `use-library-builder` migration skipped: library projects only). Tests 125/125; build 89.08 kB transferred
      (was 91.31); `npm audit --omit=dev` 0 (was 2 high). Browser on the CSP build: 46 routes, light and dark: all load,
      each has an h1, axe 0, no console errors, no write requests; Ctrl+K BLI26120001 preview → Edit form (line and
      customer loaded), not saved.

## Final: documentation and release readiness
- [x] D1 User guide in English and Bangla (`docs/USER_GUIDE.en.md`, `docs/USER_GUIDE.bn.md`)
- [x] D2 Admin and cashier workflows (sections 4 and 11 of both guides)
- [x] D3 Deployment guide and readiness checklist (`docs/DEPLOYMENT.md`)
- [x] D4 Screenshots (session 5, admin): see P5 above.
- [x] D5 Push project code to GitHub `main` (user-approved): fast-forwarded from `f3ee10f` to `cee828f`.
- [~] D6 Production deployment (session 8). **Prepared, not deployed.** Release tooling in `deploy/`; uploads off
  (B9) and Daily sales "Due" labelled unadjusted (B4) in the build. Next: the user runs `VPS-Preflight.ps1` over
  RDP and shares the report; then the approval gate in `RELEASE_READINESS.md` (IP-restricted release only while
  B1/B2/B10 are open).
