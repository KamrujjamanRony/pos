import { inject } from '@angular/core';
import { Router, type CanActivateChildFn } from '@angular/router';
import { access, activeMenu, allows, menuForPath } from '@/lib/permissions';
import { session } from '@/lib/session';
import { toast } from '@/lib/toast';

/** True when the user may open this URL: `view` on its menu, plus `create`/`edit` for the new/edit forms. */
export function mayOpen(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  const menu = menuForPath(path);
  const current = access.get();
  if (!allows(current, menu, 'view')) return false;
  if (/\/new\/?$/.test(path)) return allows(current, menu, 'create');
  if (/\/edit\/?$/.test(path)) return allows(current, menu, 'edit');
  return true;
}

/**
 * Keeps users on the screens their menu grants allow, the same grants the API
 * enforces on writes. It also records the screen's menu, which `ui-button`'s
 * `can` input and `*uiCan` check against.
 */
export const screenGuard: CanActivateChildFn = (_route, state) => {
  // No session: the shell sends the user to sign in.
  if (!session.get()) return true;
  if (mayOpen(state.url)) {
    activeMenu.set(menuForPath(state.url.split(/[?#]/)[0]));
    return true;
  }
  toast.error('No access', 'You do not have permission to open that screen.');
  return inject(Router).createUrlTree(['/dashboard']);
};
