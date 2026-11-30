import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { saveSession, type StoredSession } from './session';

/** A token that stays valid for an hour, so the transport never tries to renew it. */
function token(): string {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${part({ alg: 'HS256' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

function signIn(userMenu: unknown): void {
  saveSession({
    tokens: { token: token(), refreshToken: 'r', userMenu },
    user: { id: 1, userName: 'cashier', displayName: 'Cashier', role: 'User' },
  } as unknown as StoredSession);
}

const reply = (status: number, body: unknown) =>
  new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  signIn([
    { menuName: 'Sales', permissions: ['rootaccess'] },
    { menuName: 'Sales Entry', permissions: ['view', 'create'] },
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  saveSession(null);
});

describe('api transport', () => {
  it('unwraps the { success, data } envelope and sends the bearer token', async () => {
    fetchMock.mockResolvedValue(reply(200, { success: true, message: 'Success', data: [{ id: 1 }] }));
    await expect(api.post('SalesEntry/Search', {})).resolves.toEqual([{ id: 1 }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/SalesEntry/Search');
    expect(new Headers(init.headers).get('authorization')).toMatch(/^Bearer /);
  });

  it('passes a bare payload through (e.g. GET /p/T)', async () => {
    fetchMock.mockResolvedValue(reply(200, { api: 'API OK', database: 'Database OK' }));
    await expect(api.get('T', undefined, true)).resolves.toEqual({ api: 'API OK', database: 'Database OK' });
  });

  it('rejects a 200 that carries success:false, with the detail as the message', async () => {
    fetchMock.mockResolvedValue(reply(200, { success: false, message: 'Validation failed', details: 'Address is required.' }));
    await expect(api.post('SalesEntry', { customerId: 1 }, undefined, true)).rejects.toMatchObject({ message: 'Address is required.' });
  });

  it('words a 403 with the server detail', async () => {
    fetchMock.mockResolvedValue(reply(403, { success: false, details: "Required permission 'edit' on menu 'Sales Entry'." }));
    const error = await api.put('SalesEntry/1', {}).catch((caught: unknown) => caught);
    // The client check stops this first: the user has no `edit` on Sales Entry.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, message: 'You do not have edit permission on Sales Entry.' });
  });

  it('lets a granted write through to the server', async () => {
    fetchMock.mockResolvedValue(reply(200, { success: true, data: { id: 9, invoiceNo: 'BLI26110009' } }));
    await expect(api.post('SalesEntry', { customerId: 1 })).resolves.toMatchObject({ id: 9 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('explains a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.get('T', undefined, true)).rejects.toMatchObject({
      message: 'Cannot reach the server. Check your connection and that the API is running.',
    });
  });

  it('shares one round trip between identical reads in flight', async () => {
    let release!: (value: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (release = resolve)));
    const first = api.post('CustomerRegistration/Search', {});
    const second = api.post('CustomerRegistration/Search', {});
    release(reply(200, { success: true, data: [] }));
    await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
