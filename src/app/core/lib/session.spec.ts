import { describe, expect, it } from 'vitest';
import { withCurrentRoleLabel, type StoredSession } from './session';

const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (claims: Record<string, unknown>) => `${part({ alg: 'none' })}.${part(claims)}.sig`;

function stored(role: string, claims: Record<string, unknown> = {}): StoredSession {
  return {
    tokens: { token: jwt(claims), refreshToken: 'r' } as StoredSession['tokens'],
    user: { id: 1, userName: 'u', displayName: 'u', role, avatarHue: 0 },
  };
}

describe('withCurrentRoleLabel (F9 for sessions saved before the fix)', () => {
  it('relabels the old "Administrator" fallback as "User" without the super-admin claim', () => {
    expect(withCurrentRoleLabel(stored('Administrator'))?.user.role).toBe('User');
  });

  it('relabels it as "Super admin" when the token carries IsSuperAdmin', () => {
    expect(withCurrentRoleLabel(stored('Administrator', { IsSuperAdmin: 'True' }))?.user.role).toBe('Super admin');
  });

  it('leaves current labels and empty sessions alone', () => {
    const guest = stored('Guest');
    expect(withCurrentRoleLabel(guest)).toBe(guest);
    expect(withCurrentRoleLabel(null)).toBeNull();
  });
});

describe('currentUserName', () => {
  it('is empty without a session, never a real user name', async () => {
    const { currentUserName, session } = await import('./session');
    session.set(null);
    expect(currentUserName()).toBe('');
  });
});
