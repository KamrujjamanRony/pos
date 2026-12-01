# Next session checkpoint

Updated: 2026-12-01, end of session 5 (pass 2, admin signed in by the user).

## State

- **Branch:** `main`. Latest commit: run `git log -1` (the session ended with a documentation commit after
  `ca13e16`). `origin/main` = `f89b984`; everything after it is **local only**. The user does not want pushes.
- **Working tree:** clean after the final commit.
- **Tests:** `npx ng test --watch=false` → **116/116** (16 files). **Build:** `npx ng build` OK, initial
  344.9 kB raw / **91.24 kB** transferred, no warnings.
- **Verified live (admin, dev API):** POS sale BLI26120001: figures, request payload, response, stock,
  receipt, A4, reprint; discount and overpayment refusals. axe: 0 violations on all 46 routes, light + dark.
  13 screenshots in `docs/screenshots/`, linked from both guides.
- **Fixed this session:** POS branch (was always the first listed), −0.00 change, discard-draft guard, B10 POS
  message, role label, returnUrl, `postBy` fallback, 13 accessibility issues. Details: `IMPLEMENTATION_LOG.md`.

## Test data left in the dev database (do not delete without the user's OK)

- Sale **BLI26120001**: QA TEST CUSTOMER (session 5), ALT Reagent Kit × 2, ৳5,760, Chattogram Branch, cash.
- Customer **QA TEST CUSTOMER (session 5)** (id 3, contact 01000000000).
To remove: delete the sale from **Sales → Invoices** first (2 ALT return to Chattogram stock), then the
customer from **Customer registration**.

## What is left (needs someone else)

1. **User:** OK to delete the test data above (backlog P5.7); approvals for F8 (Angular 22.3 update, plan in
   `RELEASE_READINESS.md`), P4.4 test users, D6 deployment.
2. **Backend owner** (`docs/BACKEND-HANDOVER.md`): B1, B2, B10, B11, B12 (walk-in `customerId: null`?), B4
   (also in Daily sales "due"), B3, B9.
3. Optional manual pass: NVDA screen reader, 200 % zoom (P5.1); sign-in page re-scan.

## Important files

`src/app/core/lib/invoice-totals.ts` · `features/pos/pos-terminal.ts` (branch picker `POS_BRANCH_KEY`) ·
`layout/leave-guard.ts` · `core/lib/permissions.ts` · `core/lib/session.ts` · `public/web.config` ·
`scripts/serve-prod.mjs` · `.claude/dev-test-user.local.json` (git-ignored; never print it).

## Lessons

- `scripts/serve-prod.mjs` with no API argument proxies `/api` to the **dev** API, although Settings →
  Connection then shows the production address (it reports the build config). Confirm the target before writes.
- Capture print output without a dialog by proxying `HTMLIFrameElement.prototype.contentWindow` for the
  "Print document" frame (the app's load handler runs before anything attached later).
- Scan many routes in one page by clicking the app's own links (the scanner stays loaded); don't rebuild while
  such a scan runs (new chunk names 404 for the old page).
- Typing straight after opening a combobox can land in the previous field (focus moves a frame later).
- Files here are CRLF; scripted replacements must normalise line endings. No Python; use Node.

## Resume commands

```powershell
cd D:\projects\.production\pos-biopro
git status; git log --oneline -10
npx ng test --watch=false
npx ng build
curl.exe -s http://localhost:1005/p/T
```

## Continuation prompt (copy into a new session)

```
Continue the BioPro POS frontend in D:\projects\.production\pos-biopro. Read CLAUDE.md, then
PROJECT_STATUS.md, TASK_BACKLOG.md, NEXT_SESSION.md, KNOWN_ISSUES.md, RELEASE_READINESS.md. Check git
state against NEXT_SESSION.md. Local commits are fine; do not push or deploy. All frontend work that does
not need approval is done. Pick up whichever I enable: (a) delete the session-5 test sale and customer on
the dev API; (b) run the F8 Angular update per RELEASE_READINESS.md; (c) the API owner answered or fixed
items in docs/BACKEND-HANDOVER.md: re-test them. Update the checkpoint files when done.
```
