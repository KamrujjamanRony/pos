# Final QA report

Date: 2026-12-01 (end of session 5). Environment: Windows 11, Node, Angular 22.1.4, dev API
`http://localhost:1005/p` (up: "API OK / Database OK"), production build served by
`scripts/serve-prod.mjs 4400` with the IIS headers and CSP. Browser account: restricted test user
devtest01 (no super-admin claim). Nothing was pushed or deployed in session 5.

Verification levels used below: **Unit** (automated, mocked API) · **Browser** (production build, dev
API) · **API** (HTTP probe against the dev API) · **Blocked** (reason).

## Automated

| Check | Result |
|---|---|
| `npx ng test --watch=false` | **111/111 pass**, 15 files (101 at session start; +10 this session) |
| `npx ng build` | **Pass**, no warnings; initial 344.59 kB raw / **91.16 kB** transferred |
| `npm audit --omit=dev` | 2 high (Angular router SSR-only; zod in CLI tooling): F8, needs approval |
| axe-core 4.14.1 | 0 violations on 6 screens + Ctrl+K, light and dark (`ACCESSIBILITY_AUDIT.md`) |

## Financial calculations

| Rule (API docs) | Verified |
|---|---|
| Line total = quantity × rate, rounded per line; quantity 3 dp | Unit (`invoice-totals.spec.ts`) |
| Discount percent ≤ 100, amount ≤ total (INVALID_DISCOUNT) | Unit + component (no request sent) |
| Invoice form refuses overpayment (INVALID_PAYMENT) | Unit + component |
| POS gives change; posts payable as `receiveAmount` | Component test on the real payload |
| Zero, negative and decimal edge cases | Unit |
| Live sale in a browser, payload in the network tab | **Blocked**: devtest01 sees no items (B10); admin sign-in needs the user |

## Browser checks this session (production build under CSP)

| Check | Result |
|---|---|
| POS with an empty catalogue explains it ("No items to sell") | Pass |
| Top bar label for a non-admin session saved before F9 | Pass ("User") |
| Direct URLs to ungranted screens (`/catalogue/items`, `/admin/settings`) | Pass (sent to dashboard) |
| Skip link first in Tab order, focuses `main` | Pass |
| Ctrl+K opens modal with focus in search; Escape closes and returns focus | Pass (after fix) |
| Console errors / failed requests on the screens visited | None |

## API probe (B10)

Anonymous vs devtest01 token, body `{}`: items 2→0, customers 1→0, suppliers 1→0, openings 1→0,
customer prices 2→0, sales 3→0; stock, branches and lookups equal. See `docs/BACKEND-HANDOVER.md`.

## Not verified (honest list)

- Live POS sale, invoice generation, print/reprint with real items (needs admin sign-in).
- D4 screenshots (same reason; an empty catalogue would mislead readers).
- axe on screens devtest01 cannot open; screen-reader and zoom sweeps.
- Production (no deployment was made or authorized).

## Session-5 commits (local, not pushed)

`94dcaa4` B10 POS empty state + role label · `acdbf07` accessibility + returnUrl · `adce0d3` postBy
fallback · `861f261` Ctrl+K focus return · plus the documentation commit that adds this report.
