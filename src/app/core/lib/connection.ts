import { config } from "./config";
import { createStore } from "./store";

/**
 * Whether the API and its database are reachable, for the warning under the top bar.
 *
 * Polling policy: nothing extra while things work. The transport reports each
 * outcome; a network failure or a 5xx starts one check of `GET /T` (the API's
 * health answer: `{ api: "API OK", database: "Database OK" }`). Only while that
 * check fails is it repeated, every {@link RECHECK_MS} and when the browser comes
 * back online. Any successful API response clears the warning at once.
 */
export type ConnectionState = "ok" | "offline" | "api-down" | "db-down";

export interface ConnectionStatus {
  state: ConnectionState;
  /** When the last check ran (ms), for "checked at" wording; 0 before any. */
  checkedAt: number;
}

export const RECHECK_MS = 30_000;

export const connection = createStore<ConnectionStatus>({ state: "ok", checkedAt: 0 });

let checking: Promise<ConnectionState> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function set(state: ConnectionState): void {
  connection.set({ state, checkedAt: Date.now() });
  if (state === "ok") {
    clearTimeout(timer);
    timer = undefined;
    return;
  }
  // Still failing: look again later, and as soon as the network returns.
  clearTimeout(timer);
  timer = setTimeout(() => void checkConnection(), RECHECK_MS);
  if (!listening && typeof window !== "undefined") {
    listening = true;
    window.addEventListener("online", () => {
      if (connection.get().state !== "ok") void checkConnection();
    });
  }
}

async function probe(): Promise<ConnectionState> {
  let response: Response;
  try {
    response = await fetch(`${config.apiBaseUrl}/T`, { headers: { Accept: "application/json" }, cache: "no-store" });
  } catch {
    return typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "api-down";
  }
  if (!response.ok) return "api-down";
  let body: { api?: unknown; database?: unknown } | null = null;
  try {
    body = await response.json();
  } catch {
    return "api-down";
  }
  if (!/ok/i.test(String(body?.api ?? ""))) return "api-down";
  return /ok/i.test(String(body?.database ?? "")) ? "ok" : "db-down";
}

/** Checks `GET /T` now. Concurrent callers share one request. */
export function checkConnection(): Promise<ConnectionState> {
  checking ??= probe()
    .then((state) => {
      set(state);
      return state;
    })
    .finally(() => {
      checking = null;
    });
  return checking;
}

/** Called by the transport with each response status (0 = never reached the server). */
export function noteResponse(status: number): void {
  if (status > 0 && status < 500) {
    if (connection.get().state !== "ok") set("ok");
    return;
  }
  // A burst of failing requests costs one check; while down, the timer does the rechecking.
  const { state, checkedAt } = connection.get();
  if (Date.now() - checkedAt < (state === "ok" ? 5_000 : RECHECK_MS)) return;
  void checkConnection();
}

/** Clears state between tests or on sign-out. */
export function resetConnection(): void {
  clearTimeout(timer);
  timer = undefined;
  checking = null;
  connection.set({ state: "ok", checkedAt: 0 });
}
