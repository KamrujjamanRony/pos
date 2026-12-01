# Accessibility audit

Target: WCAG 2.2 AA and zero axe-core violations (project rule). Last run: 2026-12-01, session 6.

## How it was tested

1. **axe-core 4.14.1** (dev dependency since session 5), tags `wcag2a, wcag2aa, wcag21a, wcag21aa,
   wcag22aa, best-practice`, run inside the **production build under the real CSP**:
   ```powershell
   npx ng build
   npm run a11y:stage            # copies axe.min.js into dist (build output, not committed)
   node scripts/serve-prod.mjs 4400
   ```
   then in the page: load `/__axe.min.js`, wait for entrance animations (≈2.5 s; earlier sessions learned
   that opacity-0 frames read as 1:1 contrast), `axe.run(document, …)`.
2. **Keyboard** in the browser pane: Tab order, skip link, Ctrl+K open/Escape, focus return.
3. **Unit tests** for focus logic (`layout/layout-state.spec.ts`).
4. Session 3 (P3.4) in-page WCAG checks on 12 screens + sign-in, both themes: see `TASK_BACKLOG.md`.

Pass 1 (restricted test user devtest01) covered the screens it may open. Pass 2 (admin session, same day)
covered **all 46 app routes** with real demo data, by clicking the app's own links so the scanner stayed
loaded; every route also had to show its `h1` and make no failed (≥ 400) request.

## Results

**All 46 routes: 0 violations in light and in dark** (after the fixes below; re-scan of the four affected
screens in both themes confirmed). Every route rendered its `h1`; no HTTP errors.

Pass 1 detail (restricted user):

| Screen | Light | Dark |
|---|---|---|
| Dashboard | 0 violations (46 passes) | 0 |
| POS terminal (empty catalogue state) | 0 | 0 |
| Sales invoices list | 0 | 0 |
| New sales invoice | 0 | 0 |
| Branches | 0 | 0 |
| Ctrl+K palette (open, and with a document number typed) | 0 | 0 |

axe "needs review" items: `color-contrast` on dashboard tiles/charts (5 nodes: text over gradients and
chart fills, which axe cannot compute) and `th-has-data-cells` on the empty invoice table. Session 3
measured gradient text by canvas sampling: all ≥ 4.5:1.

## Fixed in session 5

| Rule | WCAG | Where | Fix |
|---|---|---|---|
| label-content-name-mismatch | 2.5.3 Label in Name | Sidebar logo link ("BioPro POS home" vs visible "BioPro POS / Hospital equipment & reagents"), every screen | Named by its visible text plus a hidden ", home"; `aria-label` only when the rail is collapsed (no visible text). |
| label-content-name-mismatch | 2.5.3 | Account button ("Account menu" vs visible name and role), every screen | `aria-label` removed; initials `aria-hidden`; hidden ", account menu" suffix. |
| target-size | 2.5.8 Target Size (Minimum) | Combobox "Clear selection" button, 20×20 px, every picker | 24×24 px (fits the existing `pr-14` padding). |
| color-contrast | 1.4.3 | Ctrl+K: secondary text on the selected row, dark theme 4.15:1 | `text-muted` on the selected row. |
| Focus order | 2.4.3 | Ctrl+K: Escape/backdrop left focus on `<body>` | Focus returns to the element that had it (`closePalette`); not when the palette navigates. |
| scrollable-region-focusable | 2.1.1 Keyboard | POS cart lines (scrolling list) | `tabindex="0"`, `role="region"`, named "Cart lines". |
| label-content-name-mismatch | 2.5.3 | Courier board forward button ("Advance BLI…" vs visible next status) | "Move BLI… to <status>". |
| list / listitem | 1.3.1 Info and Relationships | Staff & referral report: a custom element sat between `<ul>` and `<li>` | The ranked-list component renders its own `<ul>`. |
| definition-list | 1.3.1 | Employee cards: an icon element directly inside `dl > div` | Icon moved inside the `<dd>`. |
| heading-order | 1.3.1 (best practice) | Employee cards were `h3` under the page `h1` | `h2`. |

## Verified (browser, session 5)

- Skip link is the first Tab stop, shows a 2 px outline, and moves focus to `<main id="main-content">`.
- Ctrl+K opens an `aria-modal` dialog with focus in "Search screens or documents"; Escape closes it and
  focus returns.
- Native `<dialog>` modals (`ui/modal.ts`) and the confirm dialog (`ui/overlays.ts`) restore focus on
  close; the POS cart sheet returns focus to its trigger.
- `prefers-reduced-motion` is honoured (`theme.ts`, `directives/motion.ts`, charts).

## Session 6 (2026-12-01): remaining checks

Scanner note: the browser pane was hidden, so CSS transitions froze mid-way in background tabs and gave a false
1.6:1 contrast hit. Every scan now calls `document.getAnimations().forEach(a => a.finish())` before `axe.run`.

| Check | Method | Result |
|---|---|---|
| Sign-in page | `/login` on `127.0.0.1:4400` (own storage origin, so the admin on `localhost` stayed signed in); axe light + dark, clean form and after an empty submit | **0 violations.** Two issues found by inspection and fixed (below) |
| All 46 routes, final build | axe light + dark via the app's own links; `h1` and failed-request check | **0 violations**, all `h1` present, no request ≥ 400 |
| Edit pages | `/sales/invoices/edit?id=5` (BLI26120001), `/purchase/entries/edit?id=1`; opened, not saved | **0 violations** light + dark |
| 200 % zoom | 46 routes at 640×400 CSS px (= 1280×800 at 200 %) + sign-in, measuring the `<main>` scroller (re-run in the screenshot pass; the first run measured only the document) | No sideways scroll in `<main>`, no control off-screen, after the layout fixes below |
| 400 % reflow (WCAG 1.4.10) | 46 routes at 320×256 + sign-in, same method | Pass after the layout fixes below |
| Screen-reader exposure | Accessibility tree, ARIA states and live-region output recorded with a MutationObserver (no NVDA/JAWS installed; Narrator output can't be heard in this environment) | Pass after the fixes below. Details underneath |

**Fixed in session 6**

| Issue | WCAG | Fix |
|---|---|---|
| Field errors and hints were not linked to their control: a screen reader said "invalid" with no reason (every `ui-field`, 27 screens) | 1.3.1, 3.3.1 | `UiField` gives the message id `{for}-message` and adds it to the control's `aria-describedby` (keeps other ids). `primitives.spec.ts` |
| Sign-in: empty submit left focus on the button | 3.3.1 (usability) | Focus moves to the first field to fix; its linked error is read |
| In-app navigation was silent: focus stays on the sidebar link and title changes are not read | 4.1.3 (best practice for SPAs) | Polite live region in the shell announces the page name after each navigation (not on first load) |
| POS: adding an item by scan or tap gave no spoken feedback | 4.1.3 | Polite region: "ALT Reagent Kit added, 1 in cart. Payable ৳ 3,200.00." `pos-terminal.a11y.spec.ts` |
| Top loading bar was a `progressbar` outside every landmark (axe `region`, caught mid-request on Opening stock) | best practice | `aria-hidden`: purely visual; background refreshes every minute would be noise |
| Invoice/purchase editors: Rate box 40 px wide, "3200" shown as "320" | 1.4.4 / 1.4.10 (content cut off) | Numeric table inputs: amounts min 5.5 rem, quantities 3.5 rem; the table wrapper scrolls if needed |
| Content area scrolled sideways: sales/purchase forms at 1280 px (Settlement card cut off, caused by the row above), POS 640–1279 px (432 px of empty space: the parked cart sheet), Sales invoices (57 px), Menu registry at 320 px | 1.4.10 Reflow | Grid columns `minmax(0,1fr)`; table wrappers `relative` (contain `sr-only` cells); `.route-enter` animation fills `backwards` so it no longer becomes the cart sheet's containing block (`319549c`) |

**Screen-reader exposure verified (browser, admin):**
- Spoken on navigation: "POS terminal", "Sales invoices"; on adding an item: the cart line above.
- Invoice view dialog: native modal `<dialog>` named by the invoice number, focus inside, Escape returns focus
  to the View button.
- Ctrl+K: `role=dialog` "Command palette", `aria-modal`; input `role=combobox` with `aria-controls`,
  `aria-expanded`, `aria-activedescendant` tracking the selected `option` in a `listbox`.
- Sign-in: `aria-invalid` + `aria-describedby` → "Enter your username." / "Enter your password.".
- Toasts: always-present polite/assertive regions (session 5).

## Not covered / open

- A real NVDA/JAWS listening pass by a person (the session-6 review checks what is exposed, not how a
  specific reader voices it). Suggested script: sign in with an error, POS scan + complete sale, open an invoice,
  Ctrl+K a document number.
- Browser zoom was emulated by viewport size (equivalent CSS pixels); text-only zoom and Windows text scaling
  were not tried.
- Editor dialogs (customers, items, receipts…) were scanned only where open by default; session 3 inspected
  them by hand, and the `ui-field` fix applies to all of them.
