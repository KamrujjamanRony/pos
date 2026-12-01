# Security audit (frontend)

Date: 2026-12-01 (session 5). Scope: the Angular app in this repository, served by the production build
under the CSP in `public/web.config`, against the dev API `http://localhost:1005/p`. Backend source is not
available (only compiled binaries in `D:\IIS\pos\server`), so backend items are evidence from HTTP
behaviour only. Earlier audit: `docs/AUDIT-2026-12-01.md`.

Severity: Critical · High · Medium · Low · Info. Status: **Fixed** (with test) · **Open (backend)** ·
**Accepted** (reason given) · **Needs approval**.

## Findings

| # | Severity | Area | Finding | Evidence | Status |
|---|---|---|---|---|---|
| S1 | Critical | API | All `Search`/`Ledger`/`Balance`/`Report` reads answer **without a token** (KNOWN_ISSUES B1). | Anonymous `POST ItemRegistration/Search {}` → 200 with every row (probe, session 5). | Open (backend). Blocks production. |
| S2 | High | API | JWT `aud` is the placeholder `https://your-frontend-domain.com`, `iss` `https://localhost:1001` (B2). | Decoded devtest01 token claims, session 5. | Open (backend). Blocks production. |
| S3 | High | API | Non-admin tokens get **only rows they posted** from every table with a `postBy` column; anonymous calls get all rows (B10). Inconsistent authorization: signing in reduces access. | See `docs/BACKEND-HANDOVER.md` §B10. | Open (backend). Frontend explains the empty POS catalogue. |
| S4 | Medium | API | `postBy` is sent by the client in every write body (per the API docs). If the server stores it as sent, a user could post records under another name and, with B10, decide who can see them. | Docs request bodies carry `"postBy": "Aman"`. Not tested: it needs a write the test user may not make. | Open (backend question). |
| S5 | Medium | Frontend | Access and refresh tokens are kept in `localStorage` (`biopro-pos.session`), readable by any script on the origin. | `core/lib/session.ts`. | Accepted: CSP `script-src 'self'` with no inline script, no `innerHTML`/`bypassSecurityTrust*` anywhere, Angular escaping. httpOnly cookies would need API changes. |
| S6 | Medium | Dependencies | `@angular/router` 22.1.4: 3 high advisories, all **SSR-only** (app is client-rendered). `zod` < 4.6.6 via `@angular/cli` (build tool, not shipped). | `npm audit --omit=dev`, session 5. | Needs approval (F8): `ng update` to 22.3.x. See `RELEASE_READINESS.md`. **Session 7: fixed by the F8 update to 22.3.0 (runtime audit 0).** |
| S7 | Low | Frontend | Sign-in `returnUrl` accepted `//host` and `/\host` (both start with `/`). The router kept them in-app, so not exploitable, but brittle. | `features/auth/login.ts`. | **Fixed** (`safeReturnUrl`, `login.spec.ts`). |
| S8 | Low | Frontend | `currentUserName()` fell back to a real user's name (`Aman`) as `postBy` when no session existed. Unreachable for writes (they need a session) but wrong in principle. | `core/lib/session.ts`. | **Fixed** (empty fallback, `session.spec.ts`). |
| S9 | Low | Hosting | No `Strict-Transport-Security` header in `web.config`. | `public/web.config`. | Accepted: add HSTS at deployment once the site is HTTPS-only (adding it to an HTTP test site would lock browsers out). Listed in `docs/DEPLOYMENT.md` steps. |
| S10 | Info | Frontend | `userMenu` puts `rootaccess` on every top-level menu (B5). | Token claims. | Ignored by `permissions.ts` (tests). |

## Checks that passed

- **XSS / unsafe HTML:** no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`,
  `new Function` or `bypassSecurityTrust*` in `src` (grep, session 5). Print views build text through
  Angular templates.
- **CSP and headers:** `default-src 'self'; script-src 'self'`, `frame-ancestors`-equivalent
  `X-Frame-Options: SAMEORIGIN`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. The whole session-5
  browser run used `scripts/serve-prod.mjs` (same headers) with no CSP violations in the console.
- **Secrets:** no credentials in tracked files. The test user's password lives only in
  `.claude/dev-test-user.local.json`, matched by `.gitignore` (`/.claude/*.local.*`). Every commit this
  session was checked with `git diff | grep -i password|secret|bearer`.
- **Logging:** the only `console.*` call is `console.error` for a bootstrap failure in `main.ts`; tokens are
  never logged.
- **Authorization in the UI:** grants come only from `userMenu`; route guard, sidebar, buttons and Ctrl+K
  share `mayOpenPath`/`allows` (`permissions.spec.ts`). Browser, session 5: devtest01 typed
  `/catalogue/items` and `/admin/settings` and was sent to the dashboard. The API enforces writes too.
- **Session renewal:** `token-refresh.spec.ts` (9 tests): 401 → one shared refresh → replay; renewal 60 s
  before expiry; other tabs adopt rotated tokens without a second refresh; a refused refresh ends the
  session once; 5xx keeps it; no retry loop; guests never renew. Sign-out in one tab ends the others
  (`storage` event).
- **Error messages:** the UI shows the API's `message`/`errors` text; no stack traces or request bodies.
- **Transport:** production uses the same-origin `/api` path (no mixed content); `http://localhost:1005`
  appears only in `environment.development.ts`.

## Remaining risks

1. S1–S4 are backend issues and block real data. Handover: `docs/BACKEND-HANDOVER.md`.
2. S6 needs the Angular patch update (approval).
3. S5 stays as long as the API issues bearer tokens to JavaScript.
