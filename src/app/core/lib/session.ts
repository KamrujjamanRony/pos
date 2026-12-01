import type { AuthTokens, SessionUser } from "./models";
import { createStore, readStorage, writeStorage } from "./store";

const SESSION_KEY = "biopro-pos.session";

export interface StoredSession {
  tokens: AuthTokens;
  user: SessionUser;
}

/**
 * The signed-in session. Starts empty and is hydrated from storage on the
 * client by `restoreSession()`, so server and first client render agree.
 */
export const session = createStore<StoredSession | null>(null);

/** True once storage has been read; the shell waits for it before guarding. */
export const sessionRestored = createStore(false);

/** The session as last written by any tab. */
export const storedSession = () => readStorage<StoredSession | null>(SESSION_KEY, null);

/**
 * Sessions saved before the F9 fix carry the old fallback label "Administrator",
 * which the API never sends. Re-derive it from the token (label only, grants nothing).
 */
export function withCurrentRoleLabel(stored: StoredSession | null): StoredSession | null {
  if (!stored || stored.user?.role !== "Administrator") return stored;
  return { ...stored, user: { ...stored.user, role: hasSuperAdminClaim(stored) ? "Super admin" : "User" } };
}

export function restoreSession(): void {
  if (sessionRestored.get()) return;
  session.set(withCurrentRoleLabel(storedSession()));
  sessionRestored.set(true);

  // Every tab follows the stored session. A refresh rotates the refresh token,
  // so a tab still holding the old one would fail its next renewal and sign the
  // user out; a sign-out in one tab ends the others too.
  window.addEventListener("storage", (event) => {
    if (event.key === SESSION_KEY || event.key === null) session.set(withCurrentRoleLabel(storedSession()));
  });
}

export function saveSession(next: StoredSession | null): void {
  session.set(next);
  writeStorage(SESSION_KEY, next ?? undefined);
}

export const currentToken = () => session.get()?.tokens.token ?? null;

/** The claims inside a JWT, without verifying it — for display decisions only, never security. */
export function tokenClaims(token: string | null | undefined): Record<string, unknown> {
  try {
    const part = (token ?? "").split(".")[1];
    if (!part) return {};
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(decodeURIComponent(escape(json))) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Whether the token carries the `IsSuperAdmin` claim. **Display only**: it decides
 * wording (e.g. that the invoice list is limited to the user's own invoices,
 * which the API does for everyone else). It grants nothing; access comes from
 * `userMenu` (see `permissions.ts`).
 */
export function hasSuperAdminClaim(stored: StoredSession | null = session.get()): boolean {
  return String(tokenClaims(stored?.tokens.token).IsSuperAdmin ?? "").toLowerCase() === "true";
}

/** The `postBy` value: the signed-in user. Never a real person's name as a fallback. */
export const currentUserName = () => session.get()?.user.userName ?? "";
