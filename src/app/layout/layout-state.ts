import { createStore } from "@/lib/store";

const COLLAPSED_KEY = "biopro-pos.sidebar";

/** Rail mode on desktop. */
export const sidebarCollapsed = createStore(false);
/** Drawer on phones and tablets. */
export const mobileNavOpen = createStore(false);
/** Command palette visibility. */
export const paletteOpen = createStore(false);

/** Where focus was when the palette opened; it goes back there when the palette closes without navigating. */
let paletteOpener: HTMLElement | null = null;

export function openPalette(): void {
  const active = document.activeElement;
  paletteOpener = active instanceof HTMLElement && active !== document.body ? active : null;
  paletteOpen.set(true);
}

/** Closes the palette. `restoreFocus` is false when it navigates: the new screen takes focus. */
export function closePalette(restoreFocus: boolean): void {
  paletteOpen.set(false);
  const opener = paletteOpener;
  paletteOpener = null;
  if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
}

let restored = false;

export function restoreLayout(): void {
  if (restored) return;
  restored = true;
  try {
    sidebarCollapsed.set(localStorage.getItem(COLLAPSED_KEY) === "1");
  } catch {
    /* ignore */
  }
  sidebarCollapsed.subscribe(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, sidebarCollapsed.get() ? "1" : "0");
    } catch {
      /* ignore */
    }
  });
}
