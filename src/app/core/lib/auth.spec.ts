import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { auth } from './auth';
import { confirm } from './confirm';

/** "Sign out of all devices" is offered to every signed-in user (account menu and Settings). */

afterEach(() => vi.restoreAllMocks());

describe('auth.confirmLogoutAll', () => {
  it('sends nothing when the user cancels', async () => {
    vi.spyOn(confirm, 'ask').mockResolvedValue(false);
    const post = vi.spyOn(api, 'post');
    expect(await auth.confirmLogoutAll()).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('asks once, then calls POST Authentication/logout-all once', async () => {
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true);
    const post = vi.spyOn(api, 'post').mockResolvedValue(undefined);
    expect(await auth.confirmLogoutAll()).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0][0]).toMatchObject({ title: 'Sign out of all devices?', tone: 'danger' });
    expect(post).toHaveBeenCalledExactlyOnceWith('Authentication/logout-all', {});
  });

  it('leaves the error to the transport and does not throw', async () => {
    vi.spyOn(confirm, 'ask').mockResolvedValue(true);
    vi.spyOn(api, 'post').mockRejectedValue(new Error('offline'));
    await expect(auth.confirmLogoutAll()).resolves.toBe(true);
  });
});
