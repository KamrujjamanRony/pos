# Deployment guide and readiness checklist

> **Session 8:** the production procedure for the Windows VPS is `deploy/RDP-DEPLOYMENT-GUIDE.md` (scripted,
> dry-run by default, IP-restricted while B1/B2/B10 are open). This page stays as background.

The app is a static Angular build served by IIS. The browser only calls this site's own `/api`;
IIS forwards it to the POS API, so the API's address never reaches the browser.

## 1. Build

```powershell
cd D:\projects\.production\pos-biopro
npm ci                       # first time on a machine
npx ng test --watch=false    # must pass
npx ng build                 # → dist\pos-biopro\browser
```

The production build uses `src/environments/environment.ts` (`apiBaseUrl: "/api"`). Nothing
environment-specific is compiled in. The API target lives in `public/web.config` (copied into the build).

## 2. IIS prerequisites (once per server)

1. **URL Rewrite** module.
2. **Application Request Routing (ARR)** with *Enable proxy* turned on (IIS Manager → server → ARR →
   Server Proxy Settings).
3. Allow the `HTTP_HOST` server variable for rewrite: IIS Manager → site → URL Rewrite → *View Server
   Variables* → add `HTTP_HOST` (or `applicationHost.config` → `rewrite/allowedServerVariables`).
4. An HTTPS binding with a valid certificate. `web.config` redirects http → https (except localhost).

## 3. Deploy

1. Copy **the contents** of `dist\pos-biopro\browser` to the site folder (replace everything; keep no stale
   `chunk-*.js`).
2. Check `web.config` in the site folder:
   - `Proxy API to backend` points to the right API (`https://apibiopro.amanstall.com/p/{R:1}`) and its
     `HTTP_HOST` matches that API host.
   - Security headers present: `Content-Security-Policy`, `Permissions-Policy`, `X-Frame-Options`,
     `X-Content-Type-Options`, `Referrer-Policy`.
   - Once the site answers only over HTTPS, add
     `<add name="Strict-Transport-Security" value="max-age=31536000" />` to `customHeaders` (not on an
     HTTP-only test site: browsers would then refuse it).
3. Recycle the app pool (not strictly needed for static files) and hard-refresh a browser.

## 4. Smoke test after deploying

- Open the site → sign in → **Settings → Connection** shows **API and database OK**.
- Dashboard loads with figures; **Ctrl+K** finds a known invoice number.
- Browser dev tools → Console: no `Content-Security-Policy` violations.
- A user without admin rights sees only their granted screens.

Check a release build locally first, with the same headers and proxy as IIS:
`npx ng build`, then `node scripts/serve-prod.mjs 4400` (dev API) or
`node scripts/serve-prod.mjs 4400 https://apibiopro.amanstall.com/p`, and open http://localhost:4400.

## 5. Rollback

Keep the previous build folder (e.g. `site_prev`). To roll back, swap the folder contents back. The
app holds no server state of its own.

## 6. Readiness checklist

| # | Item | State |
|---|---|---|
| 1 | Unit tests pass (`npx ng test --watch=false`) | ✅ 109/109 (2026-12-01, session 5) |
| 2 | Production build passes | ✅ |
| 3 | All 46 screens load without API or console errors (dev API) | ✅ |
| 4 | CSP passes on all screens (`serve-prod.mjs` sweep) | ✅ |
| 5 | Permission boundaries: super admin, restricted user, direct URLs | ✅ (read-only and cashier test accounts not yet created: needs approval) |
| 6 | **API: reads require authentication** (KNOWN_ISSUES B1) | ❌ **Blocker**: backend must fix |
| 7 | **API: real JWT issuer/audience** (B2) | ❌ **Blocker**: backend config |
| 8 | API serves uploaded files (B9), so employee photos and gallery images work | ❌ backend; then frontend P2.1 |
| 9 | Angular ≥ 22.2.1 (npm audit, SSR-only advisories) | ⚠️ recommended, needs approval |
| 10 | Code on GitHub | `main` pushed through `cee828f` (session 4, approved). Session-5 commits are local only (no push wanted). |
| 10a | **API: non-admin users see the catalogue and customers** (B10) | ❌ backend: cashiers without admin rights get an empty POS |
| 10b | axe-core scan (`npm run a11y:stage`, see `ACCESSIBILITY_AUDIT.md`) | ✅ 0 violations on reachable screens, light + dark |
| 10c | HTTPS-only, then HSTS header (step 3.2) | to do at go-live |
| 11 | User guides EN/BN, this deployment guide | ✅ |
| 12 | Print letterhead set in **Settings** on each workstation (stored per browser) | to do at go-live |

**Verdict:** the frontend is ready to deploy for testing. Do **not** put real business data
behind it until items 6 and 7 are fixed in the API.
