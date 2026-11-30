import { describe, expect, it } from 'vitest';
import { accessOf, actionForPath, allows, mayOpenPath, MENUS, type MenuName } from './permissions';
import type { StoredSession } from './session';

const ALL = ['view', 'create', 'edit', 'delete'];

/** A token whose payload carries the given claims (the signature is never checked client-side). */
function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${part({ alg: 'HS256' })}.${part(claims)}.sig`;
}

function sessionWith(userMenu: unknown, options: { role?: string; claims?: Record<string, unknown> } = {}): StoredSession {
  return {
    tokens: { token: jwt(options.claims ?? {}), refreshToken: 'r', userMenu },
    user: { id: 1, userName: 'tester', displayName: 'Tester', role: options.role ?? 'User' },
  } as unknown as StoredSession;
}

/** The login response shape: one flat entry per menu, top-level menus carrying `rootaccess`. */
const flat = (grants: Partial<Record<MenuName, string[]>>) =>
  (Object.keys(MENUS) as MenuName[]).map((menuName) => ({
    menuName,
    permissions: [...(MENUS[menuName] === null ? ['rootaccess'] : []), ...(grants[menuName] ?? [])],
  }));

describe('accessOf', () => {
  it('grants nothing for the IsSuperAdmin claim alone: only userMenu grants count', () => {
    const access = accessOf(sessionWith([], { claims: { IsSuperAdmin: 'true' } }));
    expect(allows(access, 'Branch', 'view')).toBe(false);
    expect(mayOpenPath(access, '/admin/users')).toBe(false);
  });

  it('gives a super admin everything through the full userMenu the API sends', () => {
    const everything = Object.fromEntries((Object.keys(MENUS) as MenuName[]).map((name) => [name, ALL]));
    const access = accessOf(sessionWith(flat(everything), { claims: { IsSuperAdmin: 'true' } }));
    for (const menu of Object.keys(MENUS) as MenuName[]) {
      for (const action of ALL) expect(allows(access, menu, action as never)).toBe(true);
    }
    expect(mayOpenPath(access, '/pos')).toBe(true);
  });

  it('ignores the rootaccess marker the API puts on every top-level menu', () => {
    const access = accessOf(sessionWith(flat({})));
    expect(allows(access, 'Sales', 'view')).toBe(false);
    expect(allows(access, 'Setup', 'create')).toBe(false);
  });

  it('reads tree nodes and skips unselected permissions', () => {
    const tree = [
      {
        menuName: 'Item',
        isSelected: true,
        permissionsKey: [{ permission: 'view', isSelected: true }],
        children: [
          {
            menuName: 'Category',
            isSelected: true,
            permissionsKey: [
              { permission: 'view', isSelected: true },
              { permission: 'create', isSelected: false },
            ],
            children: [],
          },
        ],
      },
    ];
    const access = accessOf(sessionWith(tree));
    expect(allows(access, 'Category', 'view')).toBe(true);
    expect(allows(access, 'Category', 'create')).toBe(false);
  });

  it('keeps guests read-only', () => {
    const access = accessOf(sessionWith([], { role: 'Guest' }));
    expect(mayOpenPath(access, '/sales/invoices')).toBe(true);
    expect(mayOpenPath(access, '/sales/invoices/new')).toBe(false);
    expect(mayOpenPath(access, '/pos')).toBe(false);
    expect(allows(access, 'Branch', 'delete')).toBe(false);
  });

  it('has no access without a session', () => {
    expect(mayOpenPath(accessOf(null), '/sales/invoices')).toBe(false);
  });
});

describe('mayOpenPath', () => {
  const viewOnly = accessOf(sessionWith(flat({ 'Sales Entry': ['view'] })));
  const cashier = accessOf(sessionWith(flat({ 'Sales Entry': ['view', 'create'] })));

  it('lets a view-only user list invoices but not open the POS or the forms', () => {
    expect(mayOpenPath(viewOnly, '/sales/invoices')).toBe(true);
    expect(mayOpenPath(viewOnly, '/pos')).toBe(false);
    expect(mayOpenPath(viewOnly, '/sales/invoices/new')).toBe(false);
    expect(mayOpenPath(viewOnly, '/sales/invoices/edit?id=4')).toBe(false);
  });

  it('opens the POS and new invoices with create, but not the edit form', () => {
    expect(mayOpenPath(cashier, '/pos')).toBe(true);
    expect(mayOpenPath(cashier, '/sales/invoices/new')).toBe(true);
    expect(mayOpenPath(cashier, '/sales/invoices/edit?id=4')).toBe(false);
  });

  it('opens a parent-menu screen (reports) when any child is viewable', () => {
    expect(mayOpenPath(viewOnly, '/reports/daily-sales')).toBe(true);
    expect(mayOpenPath(viewOnly, '/finance/customer-ledger')).toBe(false);
  });

  it('keeps other modules closed', () => {
    expect(mayOpenPath(cashier, '/purchase/entries')).toBe(false);
    expect(mayOpenPath(cashier, '/admin/users')).toBe(false);
  });

  it('leaves screens with no menu (the dashboard) open to any signed-in user', () => {
    expect(mayOpenPath(viewOnly, '/dashboard')).toBe(true);
  });
});

describe('actionForPath', () => {
  it.each([
    ['/sales/invoices', 'view'],
    ['/sales/invoices/new', 'create'],
    ['/purchase/entries/edit?id=2', 'edit'],
    ['/pos', 'create'],
    ['/pos/', 'create'],
    ['/POS?x=1', 'create'],
    ['/possible', 'view'],
  ])('%s needs %s', (path, action) => {
    expect(actionForPath(path)).toBe(action);
  });
});
