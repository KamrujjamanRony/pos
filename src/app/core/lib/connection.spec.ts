import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkConnection, connection, noteResponse, RECHECK_MS, resetConnection } from './connection';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const HEALTHY = { api: 'API OK', database: 'Database OK' };

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetConnection();
});

afterEach(() => {
  resetConnection();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('connection status (P2.3b)', () => {
  it('sends nothing extra while requests succeed', () => {
    noteResponse(200);
    noteResponse(404);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(connection.get().state).toBe('ok');
  });

  it('checks GET /T once after a network failure and reports the API down', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    noteResponse(0);
    noteResponse(0); // a burst of failures shares the check
    await vi.waitFor(() => expect(connection.get().state).toBe('api-down'));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/T$/);
  });

  it('tells a database outage apart from an API outage', async () => {
    fetchMock.mockResolvedValue(reply(200, { api: 'API OK', database: 'Database not reachable' }));
    await expect(checkConnection()).resolves.toBe('db-down');
  });

  it('leaves the warning off when /T answers OK (a one-off failure)', async () => {
    fetchMock.mockResolvedValue(reply(200, HEALTHY));
    noteResponse(500);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(connection.get().state).toBe('ok');
  });

  it('rechecks every 30 s only while down, and stops once it recovers', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(reply(200, HEALTHY));
    await checkConnection();
    expect(connection.get().state).toBe('api-down');

    await vi.advanceTimersByTimeAsync(RECHECK_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(connection.get().state).toBe('ok');

    await vi.advanceTimersByTimeAsync(RECHECK_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('clears at once when any API request succeeds again', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await checkConnection();
    expect(connection.get().state).toBe('api-down');
    noteResponse(200);
    expect(connection.get().state).toBe('ok');
    await vi.advanceTimersByTimeAsync(RECHECK_MS * 2);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
