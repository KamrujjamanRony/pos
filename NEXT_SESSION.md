# Next session checkpoint

Updated: 2026-12-01, end of session 5.

## State

- **Branch:** `main`. Latest commit: run `git log -1` (session 5 ended with a documentation commit after
  `861f261`). `origin/main` = `f89b984`; everything after it is **local only**; the user does not want
  pushes. Other local branches: `biopro`, `p0-security`, `p1-completion` (all contained in `main`).
- **Working tree:** clean after the final commit.
- **Tests:** `npx ng test --watch=false` → **111/111** (15 files). **Build:** `npx ng build` OK, initial
  344.6 kB raw / **91.16 kB** transferred, no warnings.
- **Session 5 done:** B10 investigated with evidence and handover (`docs/BACKEND-HANDOVER.md`); POS empty
  state; role-label migration; `returnUrl` hardening; `postBy` fallback; axe-core scans (0 violations on
  reachable screens, light + dark) and five accessibility fixes; audits (`SECURITY_`, `ACCESSIBILITY_`,
  `PERFORMANCE_AUDIT.md`), `FINAL_QA_REPORT.md`, `RELEASE_READINESS.md` (F8 upgrade plan); guides, known
  issues, coverage, deployment checklist updated.

## What is left (all needs someone else)

1. **Admin sign-in by the user** in the browser pane (`pos-biopro-prod-csp`, http://localhost:4400). Then:
   - P4.3 live check: POS sale with overpayment → network payload `receiveAmount` = net, change shown;
     print and reprint; then delete the sale from the invoice list (stock restored). Invoice form:
     overpay → inline warning, Save refuses, no request.
   - D4 screenshots (POS with cart, invoice list, invoice form, dashboard, stock, a report, light + dark)
     into `docs/screenshots/`, linked from both guides; `resize_window` 1280×800. No customer personal data.
   - axe scan of the admin-only screens (purchases, finance, cash, loans, reports, people, users, menus).
2. **Approvals:** F8 Angular 22.3 update (plan in `RELEASE_READINESS.md`), P4.4 test users
   (`qa-readonly`: view on all menus; `qa-cashier`: Sales Entry view+create, Item/Customer view), D6 deploy.
3. **Backend owner:** B1, B2, B10, B11 (`docs/BACKEND-HANDOVER.md`), then B3, B9 (→ P2.1).
4. Optional manual pass: NVDA screen reader and 200 % zoom (P5.1).

## Important files

`src/app/core/lib/invoice-totals.ts` (financial rules) · `core/lib/permissions.ts` · `core/lib/session.ts` ·
`core/lib/token-refresh.ts` · `features/pos/pos-terminal.ts` · `layout/command-palette.ts` ·
`public/web.config` (CSP) · `scripts/serve-prod.mjs` · `.claude/dev-test-user.local.json` (git-ignored test
user; never print it).

## Lessons

- In-page checks must wait for entrance animations (opacity 0 reads as 1:1 contrast).
- `history.pushState` + `popstate` does not move the Angular router; navigate the page for each scan.
- axe joins stacked text spans without a space, so an `aria-label` cannot "contain" two-line visible text;
  name such controls by their content plus `sr-only` text.
- Files here are CRLF: scripted string replacements must allow `\r\n` (or use the Edit tool).
- No Python on this machine; use Node for scripts.

## Resume commands

```powershell
cd D:\projects\.production\pos-biopro
git status; git log --oneline -8
npx ng test --watch=false
npx ng build
curl.exe -s http://localhost:1005/p/T
```

## Continuation prompt (copy into a new session)

```
Continue the BioPro POS frontend in D:\projects\.production\pos-biopro. Read CLAUDE.md, then
PROJECT_STATUS.md, TASK_BACKLOG.md, NEXT_SESSION.md, KNOWN_ISSUES.md, RELEASE_READINESS.md. Check git
state against NEXT_SESSION.md. Local commits are fine; do not push or deploy. Every unblocked task is done;
pick up whichever of these I have now enabled: (a) I am signed in as an admin in the browser pane:
do the P4.3 live sale check, D4 screenshots and the admin-screen axe scan as listed in NEXT_SESSION.md;
(b) I approve the F8 Angular update: follow RELEASE_READINESS.md; (c) the API owner fixed B10/B1/B2:
re-run the checks in docs/BACKEND-HANDOVER.md. Update the checkpoint files when done.
```
