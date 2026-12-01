# Next session checkpoint

Updated: 2026-12-01, end of session 7 (API coverage audit + B12 fix).

## State

- **Branch:** `main`. Latest commit: run `git log -1` (session 6 ended with a documentation commit after
  `319549c`). `origin/main` = `a704047` (pushed 12:30 and 12:52 on 2026-12-01 from outside this session). Commits
  after it (`319549c` onward) are **local only**. The user does not want pushes.
- **Working tree:** clean after the final commit.
- **Session 7:** canonical API inventory (195 operations; `node scripts/api-inventory.cjs` regenerates
  `API_COVERAGE.md`): A 169, D 4, E 19, F 3, B 0, C 0 → 96.0 % of 176 applicable verified, 100 % integrated.
  B12 confirmed and fixed (customer required in the POS and invoice form). Backend re-probed: B1, B2, B4, B10 open.
- **Tests:** `npx ng test --watch=false` → **122/122** (18 files). **Build:** `npx ng build` OK, initial
  345.09 kB raw / **91.31 kB** transferred, no warnings.
- **Session 6 verified (admin, dev API, read-only):** sign-in re-scan (on `127.0.0.1:4400`, own storage
  origin), all 46 routes + both edit pages axe 0 light + dark, 200 % and 400 % reflow on all routes (measured on `<main>`),
  screen-reader exposure, 13 screenshots, EN/BN guides. Details: `FINAL_QA_REPORT.md`, `ACCESSIBILITY_AUDIT.md`.
- **Fixed in session 6 (`626ba74`):** `ui-field` errors linked to inputs (all forms), sign-in focus on
  error, page-name and POS add-to-cart announcements, loading bar `aria-hidden`, editor Rate box width,
  "1 line"/"1 unit". Guides: step 4.2. Backend hand-over consolidated (B1, B2, B10, B4, B12).
- **Screenshot cleanup (`319549c` + docs):** all 13 retaken with "Demo Admin" and `api.example.com` (display
  only, see `docs/screenshots/README.md`); content-area sideways scroll fixed in 4 places. Open: F22.

## Test data kept in the dev database (user's decision, 2026-12-01: keep them)

- Sale **BLI26120001**: QA TEST CUSTOMER (session 5), ALT Reagent Kit × 2, ৳5,760, Chattogram Branch, cash.
- Customer **QA TEST CUSTOMER (session 5)** (id 3, contact 01000000000).
To remove: delete the sale from **Sales → Invoices** first (2 ALT return to Chattogram stock), then the
customer from **Customer registration**.

## What is left (needs someone else)

1. **User:** approvals for F8 (Angular 22.3 update, plan in
   `RELEASE_READINESS.md`), P4.4 test users (then P7.6 role E2E), P7.5 (send a ContactMail / forgot-password,
   click Sign out everywhere), D6 deployment. Optional: one test upload to re-check B9.
2. **Backend owner** (`docs/BACKEND-HANDOVER.md`, re-probed in session 7): B1, B2, B10, B4, B9. B12 needs
   no API change (optional clearer error); B11 is answered by the docs.
3. Manual: a person listening with NVDA/JAWS (P5.1; exposure already verified, no reader installed here).
   Optional: F22 (invoice/purchase line table scrolls ~50 px at exactly 1280 px with the sidebar open).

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
- Pass multi-line Node scripts through a quoted heredoc (`node - <<'EOF'`); `node -e "…"` in bash eats backticks.
- With the browser pane hidden, CSS transitions freeze: call `document.getAnimations().forEach(a => a.finish())`
  before `axe.run`, and emulate a viewport with `resize_window` (`innerWidth` is 0 otherwise).
- The app scrolls inside `<main>`, not the document: measure `main.scrollWidth - main.clientWidth` for reflow.
- Screenshots: emulate 1280×800 and capture at scale 1 (the pane gives 800×500); copy the `tool-results` blob.
  Redact on screen only (text nodes), and block writes with a page `fetch` guard while capturing.
- Scan the sign-in page on `http://127.0.0.1:4400/login`: a different storage origin, so the admin session on
  `localhost:4400` stays signed in.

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
not need approval is done. Pick up whichever I enable: (a) run the F8 Angular update per RELEASE_READINESS.md; (b) the API owner answered or fixed
items in docs/BACKEND-HANDOVER.md: re-test them. Update the checkpoint files when done.
```
