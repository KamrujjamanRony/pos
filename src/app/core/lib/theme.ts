import { createStore } from "./store";

export type ThemePreference = "light" | "dark" | "system";

/** Stored as a bare string, the same as the Angular build, so preferences carry over. */
export const THEME_KEY = "biopro-pos.theme";

/** Runs before first paint (inlined in the root layout) so there is no flash. */
export const THEME_BOOT_SCRIPT = `try{var s=localStorage.getItem('${THEME_KEY}')||'system';var d=s==='dark'||(s!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export const themePreference = createStore<ThemePreference>("system");
export const systemDark = createStore(false);

export const isDark = (preference: ThemePreference, system: boolean) =>
  preference === "system" ? system : preference === "dark";

function apply(): void {
  const dark = isDark(themePreference.get(), systemDark.get());
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#1b1e29" : "#f5f6fb");
}

let started = false;

/** Reads the stored preference and keeps `<html class="dark">` in sync. */
export function startTheme(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  let stored: string | null = null;
  try {
    stored = localStorage.getItem(THEME_KEY);
  } catch {
    /* blocked storage — use the default */
  }
  themePreference.set(stored === "light" || stored === "dark" ? stored : "system");

  const media = matchMedia("(prefers-color-scheme: dark)");
  systemDark.set(media.matches);
  media.addEventListener("change", (event) => systemDark.set(event.matches));

  themePreference.subscribe(() => {
    try {
      localStorage.setItem(THEME_KEY, themePreference.get());
    } catch {
      /* ignore storage failures */
    }
    apply();
  });
  systemDark.subscribe(apply);
  apply();
}

/**
 * Flips light/dark. Where View Transitions are supported, the new theme is
 * revealed as a circle growing from `origin` (the toggle that was pressed).
 */
export function toggleTheme(origin?: HTMLElement): void {
  const flip = () => themePreference.set(isDark(themePreference.get(), systemDark.get()) ? "light" : "dark");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!origin || reduced || typeof document.startViewTransition !== "function") return flip();

  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement.style;
  root.setProperty("--reveal-x", `${x}px`);
  root.setProperty("--reveal-y", `${y}px`);
  root.setProperty("--reveal-r", `${radius}px`);
  document.startViewTransition(flip);
}
