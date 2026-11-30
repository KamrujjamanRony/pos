# Next session checkpoint

- **Branch:** `p1-completion` (from `p0-security` 682b1e5). Latest verified commit: see `git log -1`, the P1 commit.
- **Last completed:** P1 (six edit screens, Ctrl+K document preview with Edit/Print/Show in list).
- **Current incomplete task:** P2.2 (Customer price list → `CustomerItemPrice/SaveAll`), then P2.3, P2.4, P2.5…
- **Files likely next:** `src/app/features/customers/customer-prices.ts`, `src/app/core/lib/pos-api.ts`
  (`saveCustomerPrices` already exists), `src/app/features/admin/settings.ts` (health), `src/app/features/sales/sales-list.ts`.
- **Tests run:** `npx ng test --watch=false` → 53/53 pass. `npx ng build` → OK. No failing tests.
- **API references:** docs `README.md` lines ~360–430 (CustomerItemPrice, SaveAll/PATCH), ~151 (Test `/p/T`),
  ~1133–1265 (SalesEntry).
- **Known risks:** B1 anonymous reads (backend), B3 sales list scoped per user, B9 uploads not served.
  Dev DB holds Demo-labelled data (remarks contain "Demo"); receipt RC26110001 remarks were edited in P1 testing.
- **Blocked on user approval:** push to GitHub, deployment, creating read-only/cashier test users, adding
  dev dependencies (Playwright, axe-core).

## Resume commands
```powershell
cd D:\projects\.production\pos-biopro
git status; git log --oneline -5
npx ng test --watch=false
npx ng build
curl.exe -s http://localhost:1005/p/T     # dev API up?
```
Dev server: preview config `pos-biopro-angular` (ng serve). Release-build check: `pos-biopro-prod-csp`
(`node scripts/serve-prod.mjs 4400`, after `npx ng build`). Dev login: Aman (password in the Postman
collection); test user `devtest01` (password in `.claude/dev-test-user.local.json`, git-ignored).
