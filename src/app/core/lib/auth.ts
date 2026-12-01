import { api, ApiError } from "./api";
import { confirm } from "./confirm";
import { hueOf } from "./format";
import type { AuthTokens, LoginRequest, SessionUser } from "./models";
import { saveSession, session, tokenClaims } from "./session";

const superAdmin = (token: string) => String(tokenClaims(token).IsSuperAdmin ?? "").toLowerCase() === "true";
import { createStore } from "./store";
import { toast } from "./toast";

/** True while a sign-in request is in flight. */
export const authBusy = createStore(false);

type RawTokens = Partial<AuthTokens> & Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);

/** The API names the bearer differently per endpoint — `token` on login, `g-token` for guests. */
function normalise(raw: RawTokens): AuthTokens {
  const token = text(raw.token) ?? text(raw.accessToken) ?? text(raw.access_token) ?? text(raw.jwt) ?? text(raw["g-token"]);
  if (!token) {
    const failure = new ApiError(200, "The server did not return a sign-in token.", raw);
    toast.error("Sign-in failed", failure.message);
    throw failure;
  }
  return {
    ...raw,
    token,
    refreshToken: text(raw.refreshToken) ?? text(raw.refresh_token) ?? "",
  } as AuthTokens;
}

function persist(raw: RawTokens, fallbackName: string, guest = false): void {
  const tokens = normalise(raw);
  // Login answers `username` (lower case); older builds said `userName`.
  const userName = tokens.userName ?? text(raw.username) ?? fallbackName;
  const user: SessionUser = {
    id: tokens.userId ?? (Number(raw.id) || 0),
    userName,
    displayName: tokens.displayName ?? userName,
    // A label only: access comes from userMenu (permissions.ts). The API sends no role name.
    role: guest ? "Guest" : (tokens.roles?.[0] ?? text(raw.role) ?? (superAdmin(tokens.token) ? "Super admin" : "User")),
    avatarHue: hueOf(userName),
  };
  saveSession({ tokens, user });
}

/** Sign-in and sign-out. The session itself lives in `session.ts`. */
export const auth = {
  async login(credentials: LoginRequest): Promise<void> {
    authBusy.set(true);
    try {
      const tokens = await api.post<RawTokens>("Authentication/Login", credentials);
      persist(tokens, credentials.username);
    } finally {
      authBusy.set(false);
    }
  },

  /** Explores the app with the read-only guest token the API exposes. */
  async loginAsGuest(): Promise<void> {
    authBusy.set(true);
    try {
      const tokens = await api.post<RawTokens>("Authentication/guest-token", {});
      persist(tokens, "Guest", true);
    } finally {
      authBusy.set(false);
    }
  },

  async forgotPassword(userName: string): Promise<void> {
    await api.post("Authentication/forgot-password", {}, { userName });
  },

  /**
   * `POST /Authentication/logout-all` revokes every refresh token this user holds,
   * signing them out on every device; then clears this browser. Tokens already
   * issued elsewhere stop at their next renewal (15 minutes at most).
   */
  async logoutAll(): Promise<void> {
    await api.post("Authentication/logout-all", {});
    saveSession(null);
  },

  /**
   * Asks first, then `logoutAll`. Any signed-in user may do this (the API needs only a
   * bearer token), so it is offered in the account menu as well as Settings → Session.
   * Resolves `false` when the user cancels; API errors are surfaced by the transport.
   */
  async confirmLogoutAll(): Promise<boolean> {
    const ok = await confirm.ask({
      title: "Sign out of all devices?",
      message: "Every browser and till signed in as you is signed out within 15 minutes, including this one, which signs out now.",
      confirmLabel: "Sign out everywhere",
      tone: "danger",
    });
    if (!ok) return false;
    try {
      await this.logoutAll();
    } catch {
      /* surfaced by the transport */
    }
    return true;
  },

  /** Clears the local session; the shell sees it go and routes to sign-in. */
  logout(): void {
    const refreshToken = session.get()?.tokens.refreshToken;
    saveSession(null);
    if (refreshToken) {
      // Best-effort revoke; the local session is already gone either way.
      api.post("Authentication/logout", { refreshToken }, undefined, true).catch(() => undefined);
    }
  },
};
