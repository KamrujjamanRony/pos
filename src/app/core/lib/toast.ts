import { createStore } from "./store";

export type ToastTone = "success" | "error" | "info" | "warn";

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  /** Set while the exit animation plays; the toast is removed after it. */
  leaving?: boolean;
}

/** Matches the `toast-out` animation in globals.css. */
const LEAVE_MS = 220;

let nextId = 1;

/** Transient, non-blocking feedback. Rendered by `<ToastHost>` in the root layout. */
export const toasts = createStore<Toast[]>([]);

function push(tone: ToastTone, title: string, message?: string, duration = 4000): number {
  // The same message twice in a row (e.g. two failed saves) restarts rather than stacks.
  const twin = toasts.get().find((toast) => !toast.leaving && toast.title === title && toast.message === message);
  if (twin) dismissToast(twin.id);
  const id = nextId++;
  toasts.set((list) => [...list, { id, tone, title, message }].slice(-4));
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}

export function dismissToast(id: number): void {
  const target = toasts.get().find((toast) => toast.id === id);
  if (!target || target.leaving) return;
  toasts.set((list) => list.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
  setTimeout(() => toasts.set((list) => list.filter((toast) => toast.id !== id)), LEAVE_MS);
}

export const toast = {
  success: (title: string, message?: string) => push("success", title, message),
  error: (title: string, message?: string) => push("error", title, message, 6000),
  info: (title: string, message?: string) => push("info", title, message),
  warn: (title: string, message?: string) => push("warn", title, message, 5000),
};
