import { inject } from '@angular/core';
import { Router, type CanActivateChildFn } from '@angular/router';
import { access, activeMenu, mayOpenPath, menuForPath } from '@/lib/permissions';
import { session } from '@/lib/session';
import { toast } from '@/lib/toast';

/** True when the signed-in user may open this URL (see `mayOpenPath`). */
export function mayOpen(url: string): boolean {
  return mayOpenPath(access.get(), url);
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
