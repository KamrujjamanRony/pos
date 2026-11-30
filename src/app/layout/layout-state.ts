import { createStore } from "@/lib/store";

const COLLAPSED_KEY = "biopro-pos.sidebar";

/** Rail mode on desktop. */
export const sidebarCollapsed = createStore(false);
/** Drawer on phones and tablets. */
export const mobileNavOpen = createStore(false);
/** Command palette visibility. */
export const paletteOpen = createStore(false);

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
