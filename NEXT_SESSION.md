# Next session checkpoint

- **Session 4:** Added `repository` metadata to `package.json`; fast-forwarded `main` to include all `p1-completion`
  commits and pushed it to `https://github.com/KamrujjamanRony/pos.git` (`cee828f`).
- **Branch:** `main`. Latest commit: see `git log -1` (session 3 ended after the role-label fix and
  this checkpoint; previous: `899b7c8` P2.3b).
- **Session 3 done:** P4.3 (invoice totals wired, `7ddd493`), P4.2b (`9a4ace7`), P4.5 (`3471f69`), P3.4 (`c5998cc`),
  P2.3b (`899b7c8`), role label fix (F9).
- **Tests:** `npx ng test --watch=false` → 101/101. `npx ng build` OK (initial 344.6 kB raw / 91.1 kB transferred).
- **Every unblocked backlog item is done.** What is left needs the user:
  1. **Admin sign-in in the browser pane** (Aman, dev API): the auto-mode classifier refused reading the password from
     the Postman collection, and devtest01 sees no items or customers (B10). With an admin session:
     - P4.3 live check: POS sale with overpayment → network payload `receiveAmount` = net, change shown; then delete
       the sale from the invoice list (stock restored). Invoice form: overpay → inline warning, Save refuses, no request.
     - D4 screenshots (POS with cart, invoice list, invoice form, dashboard, stock, a report, light + dark) into
       `docs/screenshots/`, linked from both user guides. Use `resize_window` 1280×800.
  2. Approvals still pending: push (D5), deploy (D6), test users (P4.4), Angular ≥ 22.2.1 (F8), axe-core/Playwright
     dev dependencies (full automated AXE run; the P3.4 in-page check found zero issues).
  3. Backend owner: B1, B2 (blockers for real data), B10 (new: item/customer Search empty for non-admin tokens), B3, B9.
- **Lessons:** in-page checks must wait for entrance animations (opacity 0 reads as 1.00:1 contrast). Canvas
  `fillStyle` converts `oklch()` for contrast maths. Editing a component file reloads the dev page and kills
  long-running page scripts; run long sweeps as a background promise (`window.__res`) and poll.
  Fragment links (`#id`) resolve against `<base href>`; move focus in code instead.

## Resume commands
```powershell
cd D:\projects\.production\pos-biopro
git status; git log --oneline -8
npx ng test --watch=false
npx ng build
curl.exe -s http://localhost:1005/p/T     # dev API up?
```
Dev server: preview config `pos-biopro-angular` (ng serve, port 4300). Release check: `pos-biopro-prod-csp`
(`node scripts/serve-prod.mjs 4400` after `npx ng build`). Test user `devtest01` (password in
`.claude/dev-test-user.local.json`, git-ignored; grants: Setup/Branch/Item view, Category view+create, Sales view,
Sales Entry view+create).
