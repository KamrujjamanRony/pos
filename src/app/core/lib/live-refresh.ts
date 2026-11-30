import { DestroyRef, inject } from "@angular/core";

/**
 * Live data without a push channel.
 *
 * The app is a static export that reads the API from the browser, and the API
 * has no SignalR hub, so nothing tells an open screen that another user posted
 * an invoice. Instead an open screen re-reads its data:
 *
 *  - every `POLL_MS` while the tab is visible (a hidden tab costs nothing);
 *  - straight away when the user comes back to the tab, if its data is older
 *    than `STALE_MS`, so flicking between windows does not hammer the API.
 *
 * Identical reads in flight together share one request (see `api.ts`), so a
 * slow response is never stacked up behind the next tick.
 */

/** How often an open screen re-reads its data while the tab is visible. */
export const POLL_MS = 30_000;
/** Data younger than this is not reloaded on returning to the tab. */
const STALE_MS = 15_000;
/** How often the poll checks whether its data is due. */
const TICK_MS = 5_000;

let background = 0;

/**
 * True while a poll or a return-to-tab reload is starting. Loaders and the
 * transport read it before their first `await`, and then keep what is on
 * screen: no skeleton, no blanking and no error toast for a failed request.
 */
export function isBackgroundRefresh(): boolean {
  return background > 0;
}

/**
 * Calls `refresh` every `every` ms while the tab is visible, and when the user
 * returns to the tab with data older than `STALE_MS`. The clock starts at
 * registration, which is when the screen did its own first load. Returns the cleanup.
 */
export function keepFresh(refresh: () => void, every = POLL_MS): () => void {
  let last = Date.now();

  const run = (maxAge: number) => {
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    if (Date.now() - last < maxAge) return;
    last = Date.now();
    background++;
    try {
      refresh();
    } finally {
      background--;
    }
  };

  // Switching tabs fires both events; the second one finds the data fresh.
  const onReturn = () => run(STALE_MS);
  const timer = window.setInterval(() => run(every), TICK_MS);
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("focus", onReturn);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onReturn);
    window.removeEventListener("focus", onReturn);
  };
}

/**
 * `keepFresh` for a screen, stopped when the screen is destroyed. Call it in an
 * injection context (a component field or constructor). `refresh` is called
 * fresh each time, so each reload uses the filters on screen at that moment.
 */
export function liveRefresh(refresh: () => void, destroyRef: DestroyRef = inject(DestroyRef)): void {
  destroyRef.onDestroy(keepFresh(refresh));
}
