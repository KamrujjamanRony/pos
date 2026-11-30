# Next session checkpoint

- **Branch:** `p1-completion` (from `p0-security` 682b1e5). Latest verified commit: `e7c436d` (P3.3), or newer per `git log -1`.
- **Last completed:** P3.3 responsive pass (modal width bug fixed), after P3.2 and P3.1.
- **Current incomplete task:** **P4.3**: extract a pure `invoiceTotals(lines, discount, discountType, received)`
  into `core/lib/` (used by `pos-terminal.ts` and `sales-form.ts`, which compute it inline today), and test it against
  the docs' rules (README ~1215–1230): line total = qty × price; total = sum; discountAmount = Tk ? discount :
  total × discount ÷ 100; netTotal = total − discountAmount; totalDue = netTotal − received; money 2 dp. Then P4.2b
  (token renewal tests), P3.4 (accessibility by inspection), P4.5 (request/bundle review), D4 (screenshots), P2.3b.
- **Tests run:** `npx ng test --watch=false` → 66/66. `npx ng build` → OK. No failing tests.
- **API references:** docs `README.md`: SalesEntry ~1133–1265 (totals rules: discountAmount, netTotal, totalDue;
  money 2 dp, quantity 3 dp), PurchaseEntry ~938–1025 (salesPrice copied to item master *when sent*).
- **Known risks:** B1 anonymous reads, B2 JWT audience (blockers for real data); B3 sales list per user;
  B9 uploads not served. Dev DB holds Demo data (remarks "Demo"). RC26110001 remarks were edited during
  testing; ALT Reagent Kit sales price was restored to 3,200.
- **Lesson:** UI scripts in zoneless Angular must wait about 300–500 ms after setting inputs before reading button
  state. Native `<dialog open>` is the modal, not `[role=dialog]`. Avoid regex escapes in bash heredocs;
  use the Edit tool.
- **Blocked on the user's approval:** push to GitHub (D5), deploy (D6), create read-only/cashier test users
  (P4.4), Angular upgrade to ≥ 22.2.1 (F8), dev dependencies (Playwright, axe-core).

## Resume commands
```powershell
cd D:\projects\.production\pos-biopro
git status; git log --oneline -8
npx ng test --watch=false
npx ng build
curl.exe -s http://localhost:1005/p/T     # dev API up?
```
Dev server: preview config `pos-biopro-angular` (ng serve, port 4300/4301). Release check: `pos-biopro-prod-csp`
(`node scripts/serve-prod.mjs 4400` after `npx ng build`). Dev login: Aman (password in the Postman collection);
test user `devtest01` (password in `.claude/dev-test-user.local.json`, git-ignored).
