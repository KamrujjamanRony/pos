import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { saveSession, session, storedSession, type StoredSession } from './session';
import { toast } from './toast';
import { renewSession } from './token-refresh';

/** A JWT-shaped token that expires `seconds` from now (signature not checked client-side). */
function token(seconds: number, id = 'a'): string {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${part({ alg: 'HS256' })}.${part({ exp: Math.floor(Date.now() / 1000) + seconds, jti: id })}.sig`;
}

const MENU = [
  { menuName: 'Sales', permissions: ['rootaccess'] },
  { menuName: 'Sales Entry', permissions: ['view', 'create'] },
];

function signIn(access: string, refreshToken = 'refresh-1', role = 'User'): void {
  saveSession({
    tokens: { token: access, refreshToken, userMenu: MENU },
    user: { id: 1, userName: 'cashier', displayName: 'Cashier', role },
  } as unknown as StoredSession);
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const isRefresh = (url: unknown) => String(url).endsWith('/Authentication/refresh-token');
const bearer = (init: unknown) => new Headers((init as RequestInit).headers).get('authorization');

let fetchMock: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  warn = vi.spyOn(toast, 'warn').mockReturnValue(0);
  vi.spyOn(toast, 'error').mockReturnValue(0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  saveSession(null);
});

describe('token renewal (P4.2b)', () => {
  it('renews on a 401, stores the rotated pair and replays the request once', async () => {
    const old = token(3600, 'old');
    const fresh = token(3600, 'fresh');
    signIn(old);
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return reply(200, { success: true, data: { token: fresh, refreshToken: 'refresh-2' } });
      return bearer(init) === `Bearer ${fresh}` ? reply(200, { success: true, data: [{ id: 1 }] }) : reply(401, { message: 'Unauthorized' });
    });

    await expect(api.post('SalesEntry/Search', {})).resolves.toEqual([{ id: 1 }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const refreshBody = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(refreshBody).toEqual({ token: old, refreshToken: 'refresh-1' });
    expect(session.get()?.tokens).toMatchObject({ token: fresh, refreshToken: 'refresh-2' });
    expect(storedSession()?.tokens.refreshToken).toBe('refresh-2');
  });

  it('shares one renewal between requests that fail together', async () => {
    const fresh = token(3600, 'fresh');
    signIn(token(3600, 'old'));
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return reply(200, { success: true, data: { token: fresh, refreshToken: 'refresh-2' } });
      return bearer(init) === `Bearer ${fresh}` ? reply(200, { success: true, data: [] }) : reply(401, {});
    });

    await Promise.all([api.post('SalesEntry/Search', {}), api.post('SalesEntry/Search', { q: 'x' })]);
    expect(fetchMock.mock.calls.filter(([url]) => isRefresh(url))).toHaveLength(1);
  });

  it('renews ahead of time when the token is about to expire', async () => {
    const fresh = token(3600, 'fresh');
    signIn(token(30, 'old')); // inside the 60 s early-renewal window
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? reply(200, { success: true, data: { token: fresh, refreshToken: 'refresh-2' } }) : reply(200, { success: true, data: [] }),
    );

    await api.post('SalesEntry/Search', {});
    expect(isRefresh(fetchMock.mock.calls[0][0])).toBe(true);
    expect(bearer(fetchMock.mock.calls[1][1])).toBe(`Bearer ${fresh}`);
  });

  it('adopts tokens another tab already rotated instead of spending a dead refresh token', async () => {
    const old = token(30, 'old');
    const rotated = token(3600, 'rotated');
    signIn(old);
    // Another tab renewed: storage has the new pair, this tab's memory still holds the old one.
    localStorage.setItem(
      'biopro-pos.session',
      JSON.stringify({ ...session.get(), tokens: { ...session.get()!.tokens, token: rotated, refreshToken: 'refresh-2' } }),
    );

    await expect(renewSession()).resolves.toBe('renewed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(session.get()?.tokens.token).toBe(rotated);
  });

  it('ends the session once, with one notice, when the refresh token is refused', async () => {
    signIn(token(3600));
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? reply(400, { success: false, message: 'Invalid refresh token' }) : reply(401, {}),
    );

    await expect(Promise.all([api.post('SalesEntry/Search', {}), api.post('SalesEntry/Search', { q: 'y' })])).rejects.toMatchObject({ status: 401 });
    expect(session.get()).toBeNull();
    expect(storedSession()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('keeps the session when the server cannot renew right now (5xx)', async () => {
    signIn(token(3600));
    fetchMock.mockImplementation(async (url: string) => (isRefresh(url) ? reply(503, {}) : reply(401, {})));

    await expect(api.post('SalesEntry/Search', {}, undefined, true)).rejects.toMatchObject({ status: 0 });
    expect(session.get()).not.toBeNull();
  });

  it('does not renew for a 401 that means "not allowed" rather than a bad token', async () => {
    signIn(token(3600));
    fetchMock.mockResolvedValue(reply(401, { message: 'You are not allowed to use this API.' }));

    await expect(api.post('SalesEntry/Search', {}, undefined, true)).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(session.get()).not.toBeNull();
  });

  it('does not loop: a 401 after a successful renewal ends the session', async () => {
    signIn(token(3600));
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? reply(200, { success: true, data: { token: token(3600, 'n'), refreshToken: 'refresh-2' } }) : reply(401, {}),
    );

    await expect(api.post('SalesEntry/Search', {})).rejects.toMatchObject({ status: 401 });
    expect(fetchMock.mock.calls.filter(([url]) => isRefresh(url))).toHaveLength(1);
    expect(session.get()).toBeNull();
  });

  it('never renews a guest session', async () => {
    signIn(token(30), 'refresh-1', 'Guest');
    await expect(renewSession()).resolves.toBe('rejected');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
