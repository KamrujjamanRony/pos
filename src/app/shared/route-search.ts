import { effect, inject, signal, untracked, type Signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

/** What `?open=` asks a list to do with the document named by `?q=`. */
export type OpenAction = 'view' | 'edit' | 'print';
const ACTIONS: readonly OpenAction[] = ['view', 'edit', 'print'];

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

export interface OpenFromRoute<T> {
  search: WritableSignal<string>;
  from?: WritableSignal<string>;
  /** The loaded rows; the action runs once the named document is among them. */
  rows: Signal<readonly T[]>;
  numberOf: (row: T) => string | null | undefined;
  view?: (row: T) => void;
  edit?: (row: T) => void;
  print?: (row: T) => void;
}

/**
 * `searchFromRoute` plus `?open=view|edit|print`: once the list has loaded the
 * document named by `?q=`, it runs that action on it a single time, then drops
 * `open` from the address so a reload does not repeat it. The command palette
 * builds these links; the screen still checks permissions (its handlers sit
 * behind the same buttons, and the API enforces them).
 */
export function openFromRoute<T>(options: OpenFromRoute<T>): true {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const pending = signal<{ number: string; action: OpenAction } | null>(null);

  route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
    const q = params.get('q');
    if (q) options.search.set(q);
    const date = params.get('from');
    if (date && options.from && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < options.from()) options.from.set(date);
    const action = params.get('open') as OpenAction | null;
    if (q && action && ACTIONS.includes(action)) pending.set({ number: q.toUpperCase(), action });
  });

  effect(() => {
    const wanted = pending();
    if (!wanted) return;
    const row = options.rows().find((candidate) => (options.numberOf(candidate) ?? '').toUpperCase() === wanted.number);
    if (!row) return;
    untracked(() => {
      pending.set(null);
      options[wanted.action]?.(row);
      void router.navigate([], { relativeTo: route, queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
    });
  });
  return true;
}
