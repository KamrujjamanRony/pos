# Next session checkpoint

Updated: 2026-12-01, session 8 (D6 deployment preparation).

## Session 8 (D6): prepared, NOT deployed; waiting for the user

- Release: `release/biopro-pos-web-20261201-d990b5d.zip` (git-ignored), SHA-256
  `78745EAB87EE45567B6972C4C7A669662C61467E715C2E45B5091D2339FF14AA`, built from `d990b5d`
  (tests 125/125, initial 89.18 kB). Rebuild: `powershell -ExecutionPolicy Bypass -File deployNew-ReleasePackage.ps1`.
- Scripts and guide: `deploy/` (`RDP-DEPLOYMENT-GUIDE.md` first). Claude has **no VPS access**; the user runs
  them over RDP. Every changing script is a dry run unless `-ConfirmProduction`.
- Verified from the PC (public only): both domains on the same VPS, IIS 10, Let's Encrypt to 2027-02-27,
  an older build of this app already live with ARR `/api` → API; API prefix `/p`; **B1 open on production**.
- Release changes: uploads off in production (`features.uploads`, B9); Daily sales "Due (unadjusted)" + note (B4).
- **Next step:** the user runs `VPS-Preflight.ps1 -CheckSql` and shares the report. Then fill in site name,
  physical path, API hosting/port, rewrite target, backup state and the IP allowlist, present the 10-point
  approval list (`RELEASE_READINESS.md` D6) and wait for an explicit yes before Install/Deploy.
- Do not restart or redeploy the API: it auto-applies EF migrations on start.

## State

- **Branch:** `main`. Latest commit: run `git log -1` (session 6 ended with a documentation commit after
  `319549c`). `origin/main` = `a704047` (pushed 12:30 and 12:52 on 2026-12-01 from outside this session). Commits
  after it (`319549c` onward) are **local only**. The user does not want pushes.
- **Working tree:** clean after the final commit.
- **Session 7:** canonical API inventory (195 operations; `node scripts/api-inventory.cjs` regenerates
  `API_COVERAGE.md`): A 170, D 4, E 19, F 2, B 0, C 0 → 96.6 % of 176 applicable verified, 100 % integrated.
- **Test users (user's OK, session 7):** `qa-readonly`, `qa-cashier` on the dev API; credentials only in
  `.claude/dev-test-users.local.json` (git-ignored; scripts read it, never print it). Role E2E done (P7.6); cashier
  blocked from selling by B10. Account-menu fix P7.7.
  B12 confirmed and fixed (customer required in the POS and invoice form). Backend re-probed: B1, B2, B4, B10 open.
- **Final audit (P7.8):** every matrix row has a status and a page or reason; no safe, unblocked frontend task
  left. F22 fixed (P7.9). Handover rewritten per blocker with acceptance criteria. B1, B2, B4, B9, B10 open.
- **F8 done** and fast-forward merged into `main` (`164b452`) (Angular 22.3.0; runtime audit 0). Backend fixes deferred by the user.
- **Tests:** `npx ng test --watch=false` → **125/125** (19 files). **Build:** `npx ng build` OK, initial
  349.36 kB raw / **89.08 kB** transferred, no warnings.
- **Session 6 verified (admin, dev API, read-only):** sign-in re-scan (on `127.0.0.1:4400`, own storage
  origin), all 46 routes + both edit pages axe 0 light + dark, 200 % and 400 % reflow on all routes (measured on `<main>`),
  screen-reader exposure, 13 screenshots, EN/BN guides. Details: `FINAL_QA_REPORT.md`, `ACCESSIBILITY_AUDIT.md`.
- **Fixed in session 6 (`626ba74`):** `ui-field` errors linked to inputs (all forms), sign-in focus on
  error, page-name and POS add-to-cart announcements, loading bar `aria-hidden`, editor Rate box width,
  "1 line"/"1 unit". Guides: step 4.2. Backend hand-over consolidated (B1, B2, B10, B4, B12).
- **Screenshot cleanup (`319549c` + docs):** all 13 retaken with "Demo Admin" and `api.example.com` (display
  only, see `docs/screenshots/README.md`); content-area sideways scroll fixed in 4 places. F22 fixed in session 7.

## Test data kept in the dev database (user's decision, 2026-12-01: keep them)

- Sale **BLI26120001**: QA TEST CUSTOMER (session 5), ALT Reagent Kit × 2, ৳5,760, Chattogram Branch, cash.
- Customer **QA TEST CUSTOMER (session 5)** (id 3, contact 01000000000).
To remove: delete the sale from **Sales → Invoices** first (2 ALT return to Chattogram stock), then the
customer from **Customer registration**.

## What is left (needs someone else)

1. **User:** P7.5 left open by the user (ContactMail / forgot-password; needs a mail server, do not send),
   D6 deployment. Optional: one test upload to re-check B9.
2. **Backend owner** (`docs/BACKEND-HANDOVER.md`, re-probed in session 7): B1, B2, B10, B4, B9. B12 needs
   no API change (optional clearer error); B11 is answered by the docs.
3. Manual: a person listening with NVDA/JAWS (P5.1; exposure already verified, no reader installed here).

## Important files

`src/app/core/lib/invoice-totals.ts` · `features/pos/pos-terminal.ts` (branch picker `POS_BRANCH_KEY`) ·
`layout/leave-guard.ts` · `core/lib/permissions.ts` · `core/lib/session.ts` · `public/web.config` ·
`scripts/serve-prod.mjs` · `.claude/dev-test-user.local.json`, `.claude/dev-test-users.local.json` (git-ignored; never print them).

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
