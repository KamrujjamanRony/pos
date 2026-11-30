import { config } from "./config";
import type { AuthTokens } from "./models";
import { saveSession, session, storedSession, tokenClaims, type StoredSession } from "./session";
import { toast } from "./toast";

/**
 * Access-token renewal.
 *
 * The API issues short-lived access tokens (about fifteen minutes) with a
 * refresh token. `POST Authentication/refresh-token` with `{ token, refreshToken }`
 * answers a new pair — and the old refresh token stops working. So:
 *
 *  - one renewal runs at a time across every open tab (a Web Lock), and a tab
 *    that waited adopts the tokens the other tab just stored instead of
 *    spending a refresh token that is already dead;
 *  - a timer renews shortly before expiry, and again when the tab is shown or
 *    the network returns, so an idle tab is still signed in when used;
 *  - only an explicit rejection ends the session. A network failure or a
 *    server error leaves it in place to try again.
 */

/** Renew this long before the access token expires. */
const RENEW_EARLY_MS = 60_000;
/** Wait before retrying after the server could not be reached. */
const RETRY_MS = 30_000;
const LOCK_NAME = "biopro-pos.token-refresh";

export type RenewResult = "renewed" | "rejected" | "offline";

type TokenFields = AuthTokens & { expiration?: string; refreshTokenExpiration?: string };

const timeOf = (value: unknown): number | null => {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** When the access token expires: the login's `expiration`, else the JWT's `exp` claim. */
export function accessExpiry(stored: StoredSession | null = session.get()): number | null {
  const tokens = stored?.tokens as TokenFields | undefined;
  const fromField = timeOf(tokens?.expiration);
  if (fromField !== null) return fromField;
  const exp = Number(tokenClaims(tokens?.token).exp);
  return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
}

export function expiresSoon(stored: StoredSession | null = session.get()): boolean {
  const at = accessExpiry(stored);
  return at !== null && at - Date.now() < RENEW_EARLY_MS;
}

/** Guests have no refresh token; a refresh token past its own expiry is not worth sending. */
function renewable(stored: StoredSession | null): stored is StoredSession {
  if (!stored?.tokens.refreshToken || stored.user.role === "Guest") return false;
  const until = timeOf((stored.tokens as TokenFields).refreshTokenExpiration);
  return until === null || until > Date.now();
}

/** Runs `task` while holding a lock every tab of this origin shares, where the browser has Web Locks. */
function exclusively<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(LOCK_NAME, task) as Promise<T>;
  }
  return task();
}

async function exchange(): Promise<RenewResult> {
  const current = session.get();
  if (!current) return "rejected";

  // Another tab may have renewed while this one waited: its tokens are already stored.
  const latest = storedSession();
  if (latest && latest.tokens.token !== current.tokens.token) {
    session.set(latest);
    if (!expiresSoon(latest)) return "renewed";
  }
  const base = latest ?? current;
  if (!renewable(base)) return "rejected";

  let response: Response;
  try {
    response = await fetch(`${config.apiBaseUrl}/Authentication/refresh-token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ token: base.tokens.token, refreshToken: base.tokens.refreshToken }),
    });
  } catch {
    return "offline";
  }

  let body: { success?: boolean; data?: Record<string, unknown> } | null = null;
  try {
    body = await response.json();
  } catch {
    /* an empty or non-JSON answer is handled as a failure below */
  }
  const data = body?.data ?? (body as Record<string, unknown> | null);
  const token = data?.token ?? data?.accessToken;
  if (!response.ok || body?.success === false || typeof token !== "string") {
    // A server fault is not a verdict on the session; try again later.
    return response.status >= 500 ? "offline" : "rejected";
  }

  // Signed out (here or in another tab) while the request was out: stay signed out.
  if (!session.get()) return "rejected";
  saveSession({ ...base, tokens: { ...base.tokens, ...data, token } as AuthTokens });
  return "renewed";
}

let renewing: Promise<RenewResult> | null = null;

/** Renews the access token. Concurrent callers in this tab share one attempt. */
export function renewSession(): Promise<RenewResult> {
  renewing ??= exclusively(exchange).finally(() => {
    renewing = null;
  });
  return renewing;
}

let expiredNotice = 0;

/** Ends a session the server will no longer renew, with one notice however many requests noticed. */
export function expireSession(): void {
  if (!session.get()) return;
  saveSession(null);
  if (Date.now() - expiredNotice > 5_000) {
    expiredNotice = Date.now();
    toast.warn("Session expired", "Please sign in again — you will return to the page you were on.");
  }
}

/**
 * Keeps the signed-in session fresh while the app is open. Returns the cleanup.
 * Mounted once by the app shell.
 */
export function keepSessionAlive(): () => void {
  let timer: number | undefined;

  const run = async () => {
    const result = await renewSession();
    if (result === "rejected") expireSession();
    else if (result === "offline") {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, RETRY_MS);
    }
  };

  const schedule = () => {
    window.clearTimeout(timer);
    const current = session.get();
    if (!renewable(current)) return;
    const at = accessExpiry(current);
    if (at === null) return;
    // setTimeout overflows past ~24.8 days; nothing here lives that long anyway.
    const wait = Math.min(Math.max(0, at - Date.now() - RENEW_EARLY_MS), 2 ** 31 - 1);
    timer = window.setTimeout(run, wait);
  };

  // A sleeping laptop or a hidden tab can miss its timer; catch up when it matters.
  const catchUp = () => {
    if (document.visibilityState === "visible" && expiresSoon()) void run();
  };

  schedule();
  const unsubscribe = session.subscribe(schedule);
  document.addEventListener("visibilitychange", catchUp);
  window.addEventListener("online", catchUp);
  window.addEventListener("focus", catchUp);
  return () => {
    window.clearTimeout(timer);
    unsubscribe();
    document.removeEventListener("visibilitychange", catchUp);
    window.removeEventListener("online", catchUp);
    window.removeEventListener("focus", catchUp);
  };
}
