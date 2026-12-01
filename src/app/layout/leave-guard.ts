import type { CanDeactivateFn } from '@angular/router';
import { confirm } from '@/lib/confirm';

/** A screen that can hold work not yet sent to the API. */
export interface HoldsUnsavedWork {
  hasUnsavedWork(): boolean;
}

/** Asks before leaving a screen with an unposted draft (Cancel, the sidebar, Back). */
export const confirmLeave: CanDeactivateFn<HoldsUnsavedWork> = (screen) =>
  !screen?.hasUnsavedWork?.() ||
  confirm.ask({
    title: 'Discard this draft?',
    message: 'The lines you entered have not been posted and will be lost.',
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    tone: 'danger',
  });
