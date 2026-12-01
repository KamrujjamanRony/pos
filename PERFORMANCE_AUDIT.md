# Performance audit

Date: 2026-12-01 (session 5; request counts from session 3, P4.5). Build: `npx ng build` (production).

## Bundle

| | Raw | Transferred (est.) |
|---|---|---|
| **Initial total** | **344.59 kB** | **91.16 kB** (baseline 91.1 kB kept) |
| shared framework chunk | 159.92 kB | 48.06 kB |
| `main` | 112.37 kB | 29.77 kB |
| `styles` (Tailwind 4) | 62.71 kB | 10.20 kB |
| Largest lazy chunks | shell 44.8 kB / 12.1 kB · pos-terminal 30.6 kB / 8.7 kB · deposit-withdrawals 25.1 kB / 7.4 kB | |

- 49 routed pages (sign-in plus 48 app routes, counting new/edit forms), each lazy (`loadComponent`). No build warnings, no budget overruns.
- Session-5 changes added ≈0.06 kB to the initial load (role-label migration); axe-core is a dev dependency
  only and is never bundled (`npm run a11y:stage` copies it into `dist` by hand for scans).
- Zoneless change detection with signals; `OnPush` is the default (Angular 22).

## Requests (dev API, P4.5)

- No duplicate requests on the main screens. Cold loads: POS 18 (one per lookup list), invoice list 2,
  dashboard 26 (its two `Report/DailySales` calls are this period and the previous one, by design).
- Moving inside the app: dashboard → POS 0 requests (lookup cache), invoice form 0.
- Identical reads in flight share one request (`api.ts`, tested in `api.spec.ts`).

## Caching and freshness (financial data)

| Data | Policy | Why it is safe |
|---|---|---|
| Lookup lists (items, customers, branches, accounts…) | Shown from memory, revalidated in the background when older than 30 s (`lookups.ts`) | The server re-checks prices, stock (`INSUFFICIENT_STOCK`) and references on every save. |
| Open lists and reports | Re-read every 30 s while the tab is visible, and on return to the tab if older than 15 s (`live-refresh.ts`) | A hidden tab costs nothing; no stale totals after switching windows. |
| Ctrl+K document previews | Kept per number while the app is open; dropped when the document is edited from the palette | Read-only preview; the edit screen always loads fresh. |
| Connection check (`GET /T`) | Only after a network failure or 5xx; every 30 s only while failing | No polling while healthy. |

No HTTP caching of API responses was added: stock and balances must stay live.

## Large data

- The API has no paging or server-side sort (KNOWN_ISSUES B6); lists sort and page on the client.
  With the dev data set (tens of rows) every list renders instantly. **Not measured:** thousands of
  rows. If production lists grow past a few thousand rows, server paging is needed in the API first.
- Catalogue search on the POS filters the in-memory list per keystroke (`computed`), fine for the item
  counts a shop catalogue has.

## Findings

None needing a change. Watch items:
- List sizes once real data is loaded (B6).
- **Idle traffic (measured, admin session):** the shell re-reads all 18 lookup lists every 60 s while the
  tab is visible (`shell.ts` → `lookups.refreshAll`), plus each open screen's own 30 s refresh: about 19
  small requests a minute per open workstation (~1,100 an hour). It keeps POS prices and pickers current
  across users and unchanged lists do not re-render. If the API host struggles with many tills, refresh only
  the lists the open screen uses.
