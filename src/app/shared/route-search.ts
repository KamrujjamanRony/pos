import { inject, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

/**
 * Lets a list screen be opened on one document: `?q=` fills its search box and
 * `?from=` widens its date range back to that date (never narrows it).
 * Call from a field initializer or constructor.
 */
export function searchFromRoute(search: WritableSignal<string>, from?: WritableSignal<string>): true {
  inject(ActivatedRoute)
    .queryParamMap.pipe(takeUntilDestroyed())
    .subscribe((params) => {
      const q = params.get('q');
      if (q) search.set(q);
      const date = params.get('from');
      if (date && from && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < from()) from.set(date);
    });
  return true;
}
