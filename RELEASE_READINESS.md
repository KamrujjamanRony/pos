# Release readiness

Date: 2026-12-01 (session 5). Branch `main`; see `NEXT_SESSION.md` for the latest commit.

## Verdict

**Frontend: ready for a test deployment. Production with real data: not ready.** The blockers are in the
API (B1, B2, B10), plus the user approvals listed below.

## Gates

| Gate | State | Evidence |
|---|---|---|
| Automated tests | ✅ 111/111 | `npx ng test --watch=false`, session 5 |
| Production build | ✅ 91.16 kB transferred initial | `npx ng build`, no warnings |
| Financial maths matches the API rules | ✅ unit + component tests | `invoice-totals.spec.ts` (14), `invoice-totals.wiring.spec.ts` (payload) |
| Live POS sale in a browser | ❌ not done | Test user sees no items (B10); an admin sign-in needs the user |
| Permissions / route guard | ✅ | `permissions.spec.ts`; browser: devtest01 bounced from `/catalogue/items`, `/admin/settings` |
| Session renewal | ✅ | `token-refresh.spec.ts` (9) |
| Security headers / CSP | ✅ | `public/web.config`; whole session-5 run under CSP, no violations |
| Accessibility (axe) | ✅ on reachable screens | `ACCESSIBILITY_AUDIT.md` |
| Backend B1 anonymous reads | ❌ **blocker** | `docs/BACKEND-HANDOVER.md` |
| Backend B2 JWT aud/iss | ❌ **blocker** | same |
| Backend B10 non-admin sees no catalogue | ❌ **blocker for cashier accounts** | same |
| Angular patch update (F8) | ⚠️ needs approval | below |
| Screenshots in the guides (D4) | ❌ needs admin sign-in | `NEXT_SESSION.md` |
| HTTPS + HSTS at go-live | to do | `docs/DEPLOYMENT.md` step 3.2 |

## F8: Angular update plan (not applied: needs approval)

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
| Admin sign-in in the browser pane | Live POS verification (P4.3) and screenshots (D4) need items and customers, which only an admin token sees (B10) | "Sign in as an admin in the browser pane at http://localhost:4400, then tell Claude." Claude makes one test sale with overpayment, checks the payload, then deletes the sale. |
| Create test users (P4.4) | Read-only and cashier accounts to verify permissions with real data | "Create users `qa-readonly` and `qa-cashier` on the dev API" with the menu grants listed in `NEXT_SESSION.md` |
| Angular patch update (F8) | Security advisories | "Run the F8 update" |
| Push session-5 commits | You said not to push; listed for completeness | none unless you ask |
| Deploy (D6) | Go-live | Only after B1/B2/B10 are fixed and you say so |

## Before deploying (exact steps)

1. API owner fixes B1, B2 and B10 (`docs/BACKEND-HANDOVER.md`), and confirms `postBy` is stamped from the token.
2. Approve and run the F8 update; rerun tests, build and the smoke list above.
3. Admin-session live checks: a POS sale (payload `receiveAmount` = payable, change shown), an invoice-form
   overpayment refusal, print and reprint; then delete the test sale.
4. Build (`npx ng build`), deploy `dist/pos-biopro/browser` per `docs/DEPLOYMENT.md`, set the API proxy and
   HTTPS; add HSTS once HTTPS-only.
5. Run the post-deploy smoke test in `docs/DEPLOYMENT.md` §4.
