# Release readiness

## D6 (2026-12-01, session 8): Windows VPS deployment prepared, NOT deployed

**Verdict: deploy only as an IP-restricted release.** Public access stays off until the API owner fixes B1, B2
and B10. Claude has no VPS access: nothing on the VPS was inspected or changed (public HTTPS checks only).

| Item | Value | Source |
|---|---|---|
| Domain / server | `https://biopro.amanstall.com` and API `https://apibiopro.amanstall.com`, same VPS (same A record), IIS 10.0 | DNS + HTTPS headers |
| HTTPS | Let's Encrypt for both names, valid to 2027-02-27; HTTP → HTTPS 301 already in place | TLS handshake |
| Live today | an older build of this app (`main-DOE25GYZ.js`) is already public; `/api` proxied by ARR to the API | `index.html`, `X-Powered-By: ARR/3.0` |
| API | ASP.NET Core .NET 10 (`Project1.dll`); routes `/p/...` come from the controllers; health `GET /p/T` (no secrets) | API docs, local API build |
| Proxy | `/api/*` → `{BackendOrigin}/p/*` only; Angular fallback excludes `/api` and `/.well-known` | `deploy/iis/web.config.template` |
| IIS site name, physical path, API hosting/port, DB backup | **unknown: needs the `VPS-Preflight.ps1` report** | — |
| Tooling | `deploy/`: `New-ReleasePackage.ps1`, `VPS-Preflight.ps1` (read-only), `Install-Deployment.ps1`, `Deploy-Release.ps1`, `Rollback-Release.ps1` (dry run unless `-ConfirmProduction`), `RDP-DEPLOYMENT-GUIDE.md`, `ENVIRONMENT-CHECKLIST.md` | |
| Auto-migration risk | the API applies pending EF migrations on start (`DbInitializer`): back up the DB before any API restart/redeploy | API docs |

### Security gate

| # | Result (2026-12-01) | Mitigation for the initial release |
|---|---|---|
| B1 | **Open on production**: anonymous `POST /p/CustomerRegistration/Search`, `/p/Employee/Search`, `/p/Branch/Search` return rows from the internet, directly and via `biopro.amanstall.com/api`. A fake `Authorization: Bearer x` header also gets data (dev API), so an IIS "header required" rule is **not** a mitigation. | IP allowlist on the frontend site **and** the API site (`Install-Deployment.ps1`). Real fix: API. |
| B2 | Open (placeholder `aud`/`iss`). Exploitable only by a party holding the signing key. | Allowlist limits exposure; owner sets `JWT:ValidIssuer/ValidAudience` (config + API restart, needs approval). |
| B10 | Open: non-admin accounts see only their own rows; cashiers cannot sell. | Initial release: administrator accounts only, on allowlisted PCs. Hiding screens is not a security control. |
| B4 | Open. | Daily sales: amber "Not for settlement" note, "Due (unadjusted)" on screen, print and CSV. |
| B9 | Open (files not served). | Uploads off in the production build (`features.uploads: false`, enforced by the package script). |

### Initial release feature matrix

| Feature | State |
|---|---|
| Sign-in, session renewal, sign-out | on |
| Dashboard, Ctrl+K, lists, ledgers, stock, cash & bank, loans | on (administrator accounts) |
| POS, sales/purchase entry, returns, receipts, payments, transfers | on for administrators; **not usable by non-admin roles (B10)** |
| Reports: profit, top items, by person | on |
| Report: Daily sales | on; "Due" labelled unadjusted, not for settlement (B4) |
| Image gallery | list, rename, delete; **upload off** (B9) |
| Employees | records on; **photo and document upload off** (B9) |
| Contact mail, forgot password | off (P7.5, no mail server) |
| Public internet access | **off**: IP allowlist until B1/B2/B10 are fixed |

### Approval gate (nothing below is done without your yes)

Run `VPS-Preflight.ps1` and share the report → I fill in site, binding, path, API port, rewrite target, backup
state → you approve → `Install-Deployment.ps1 -ConfirmProduction` → `Deploy-Release.ps1 -ConfirmProduction` →
smoke test (`deploy/RDP-DEPLOYMENT-GUIDE.md` §6). Rollback: `Rollback-Release.ps1` (§7).


Date: 2026-12-01 (updated at the end of session 7). Branch `main`; see `NEXT_SESSION.md` for the latest commit.

## Verdict

**Frontend: ready for a test deployment. Production with real data: not ready.** The blockers are in the
API (B1, B2, B10), plus the user approvals listed below. Session 6 finished every frontend check that
needs no approval or manual tool; the only frontend item left is a real NVDA/JAWS listening pass.

## Gates

| Gate | State | Evidence |
|---|---|---|
| API coverage | ✅ 195 operations audited; 176 applicable: 100 % integrated, 96.6 % verified | `API_COVERAGE.md` (session 7) |
| Automated tests | ✅ 125/125 | `npx ng test --watch=false`, session 7 |
| Production build | ✅ 89.08 kB transferred initial (Angular 22.3.0) | `npx ng build`, no warnings, session 7 |
| Financial maths matches the API rules | ✅ unit + component tests | `invoice-totals.spec.ts` (14), `invoice-totals.wiring.spec.ts` (payload) |
| Live POS sale in a browser | ✅ admin, dev API | BLI26120001: payload, change, prints, reprint (`FINAL_QA_REPORT.md`). Found and fixed the branch bug. |
| Permissions / route guard | ✅ | `permissions.spec.ts`; browser: devtest01 bounced from `/catalogue/items`, `/admin/settings` |
| Session renewal | ✅ | `token-refresh.spec.ts` (9) |
| Security headers / CSP | ✅ | `public/web.config`; whole session-5 run under CSP, no violations |
| Accessibility (axe) | ✅ 46 routes + 2 edit pages + sign-in, light + dark | `ACCESSIBILITY_AUDIT.md` (session 6) |
| Zoom 200 % / reflow 400 % | ✅ 46 routes + sign-in | same |
| Screen-reader exposure | ✅ names, roles, states, live regions; page and cart announcements added | same; a real NVDA/JAWS listening pass is still recommended (manual) |
| Screenshots and guides | ✅ all 13 retaken without personal data; guide step 4.2 corrected | `docs/screenshots/README.md` |
| Backend B1 anonymous reads | ❌ **blocker** | `docs/BACKEND-HANDOVER.md` |
| Backend B2 JWT aud/iss | ❌ **blocker** | same |
| Backend B10 non-admin sees no catalogue | ❌ **blocker for cashier accounts** | same |
| Angular patch update (F8) | ✅ done, 22.3.0; runtime `npm audit` 0 | below |
| Screenshots in the guides (D4) | ✅ 13 in `docs/screenshots/`, linked from both guides | `NEXT_SESSION.md` |
| Backend B4 settled "due" | ⚠️ worked around in lists; Daily sales report shows the server figure | `docs/BACKEND-HANDOVER.md` |
| Walk-in sales (B12) | ⚠️ confirm with the API owner | `docs/BACKEND-HANDOVER.md` |
| HTTPS + HSTS at go-live | to do | `docs/DEPLOYMENT.md` step 3.2 |

## F8: Angular update (applied in session 7 with the user's OK)

Result: 22.3.0 on branch `f8-angular-update`; tests 125/125; build 89.08 kB; 46 routes light + dark: axe 0, no console
errors; Ctrl+K preview and the edit form checked. Plan as written beforehand:

- **Now:** `@angular/*` 22.1.4, `@angular/cli`/`build` 22.1.6, TypeScript 6.0, vitest 4, Tailwind 4.
- **Target:** latest 22.x (22.3.0 on npm, 2026-12-01). Same major, inside the existing `^22.1.0` ranges, so
  no breaking API changes are expected; the release notes between 22.1 and 22.3 should still be read for
  deprecations.
- **Why:** clears the 3 high `@angular/router` advisories (SSR-only, not exploitable in this client-rendered
  app) and the `zod` advisory in the CLI (build tool). Risk today: low. Value: staying patched.
- **Command:** `npx ng update @angular/core@22 @angular/cli@22` (network install; updates
  `package-lock.json`).
- **Regression check after:** `npx ng test --watch=false`, `npx ng build` (compare the 91 kB initial
  size), then the CSP server (`node scripts/serve-prod.mjs 4400`) through sign-in, dashboard, POS,
  invoice form, Ctrl+K, one edit screen, light and dark; `npm run a11y:stage` + axe on the same screens.
  Estimated effort: under an hour if nothing breaks.

## Approval-dependent actions (nothing done without a yes)

| Action | Why it is needed | Exact request |
|---|---|---|
| Test data | Sale BLI26120001 and customer "QA TEST CUSTOMER (session 5)" are **kept** in the dev DB (user's decision). They are dev-only and never reach production. | none |
| Create test users (P4.4) | ✅ done in session 7 (`qa-readonly`, `qa-cashier`) | role E2E in `FINAL_QA_REPORT.md` |
| Angular patch update (F8) | ✅ done (session 7) | — |
| Push session-6 commits | You said not to push; listed for completeness | none unless you ask |
| Deploy (D6) | Go-live | Only after B1/B2/B10 are fixed and you say so |

## Before deploying (exact steps)

1. API owner fixes B1, B2 and B10 and answers B12 (`docs/BACKEND-HANDOVER.md`: each item has an acceptance
   test), and confirms `postBy` is stamped from the token. B4 can follow.
2. F8 is done (22.3.0); rerun tests, build and the smoke list above after any later update.
3. Repeat the live POS check on the deployed test site with the new Branch picker (done on the dev API in
   session 5); confirm walk-in behaviour (B12).
4. Build (`npx ng build`), deploy `dist/pos-biopro/browser` per `docs/DEPLOYMENT.md`, set the API proxy and
   HTTPS; add HSTS once HTTPS-only.
5. Run the post-deploy smoke test in `docs/DEPLOYMENT.md` §4.
