# Accessibility audit

Target: WCAG 2.2 AA and zero axe-core violations (project rule). Last run: 2026-12-01, session 5.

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

## Not covered / open

- Edit pages (`/sales/invoices/edit`, `/purchase/entries/edit`) were not scanned (they need a document id);
  they reuse the new-invoice and new-purchase forms, which are clean.
- Dialogs (editors, confirm) were scanned only where open by default; session 3 inspected them by hand.
- No screen-reader run (NVDA/JAWS) and no 200 %/400 % zoom sweep this session; responsive checks at 375
  and 768 px are from session 3 (P3.3).
- The sign-in page was not re-scanned (signing out would end the test session); session 3 found it clean.
