import { DestroyRef, effect, inject, signal, untracked, type Signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type ParamMap } from '@angular/router';

/** What `?open=` asks a list to do with the document named by `?q=`. */
export type OpenAction = 'view' | 'edit' | 'print';
const ACTIONS: readonly OpenAction[] = ['view', 'edit', 'print'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Typing in the search box rewrites the address at most this often. */
const WRITE_DELAY_MS = 300;

/** An extra filter kept in the address, e.g. `?status=due`. Build it with `urlParam`. */
export interface UrlParam {
  key: string;
  read: () => string;
  write: (value: string) => void;
  /** The value that is left out of the address. */
  fallback: string;
}

/** A select-style filter kept in the address; values not in `values` are ignored when read back. */
export function urlParam<S extends string>(key: string, filter: WritableSignal<S>, values: readonly S[]): UrlParam {
  return {
    key,
    fallback: untracked(filter),
    read: () => filter(),
    write: (value) => {
      if ((values as readonly string[]).includes(value)) filter.set(value as S);
    },
  };
}

/**
 * The filter values a list's address asks for. A full address (one with `to`)
 * restores exactly what was on screen; a document link (`?q=&from=` from Ctrl+K)
 * only widens the date range back to the document's date, never narrows it.
 * Exported for tests.
 */
export function filtersFromParams(
  params: Pick<ParamMap, 'get'>,
  current: { from?: string; to?: string },
): { q: string | null; from: string | null; to: string | null } {
  const q = params.get('q');
  const from = params.get('from');
  const to = params.get('to');
  const validFrom = from && ISO_DATE.test(from) ? from : null;
  const validTo = to && ISO_DATE.test(to) ? to : null;
  if (validTo) return { q, from: validFrom, to: validTo };
  return { q, from: validFrom && current.from !== undefined && validFrom < current.from ? validFrom : null, to: null };
}

/**
 * The query parameters that describe the filters on screen. Values equal to the
 * screen's defaults are left out (`null` removes them), so an untouched list keeps a clean address.
 * Exported for tests.
 */
export function paramsFromFilters(
  values: { q: string; from?: string; to?: string; extra?: Record<string, string> },
  defaults: { from?: string; to?: string; extra?: Record<string, string> },
): Record<string, string | null> {
  const dated = values.from !== undefined && (values.from !== defaults.from || values.to !== defaults.to);
  const params: Record<string, string | null> = {
    q: values.q.trim() || null,
    // Dates travel together, so an address with `to` always restores the exact range.
    from: dated ? (values.from ?? null) : null,
    to: dated ? (values.to ?? null) : null,
  };
  for (const [key, value] of Object.entries(values.extra ?? {})) {
    params[key] = value && value !== defaults.extra?.[key] ? value : null;
  }
  return params;
}

/**
 * Lets a list screen be opened on one document: `?q=` fills its search box and
 * `?from=` widens its date range back to that date (never narrows it).
 * Call from a field initializer or constructor.
 */
export function searchFromRoute(search: WritableSignal<string>, from?: WritableSignal<string>): true {
  inject(ActivatedRoute)
    .queryParamMap.pipe(takeUntilDestroyed())
    .subscribe((params) => {
      const wanted = filtersFromParams(params, { from: from?.() });
      if (wanted.q) search.set(wanted.q);
      if (wanted.from && from) from.set(wanted.from);
    });
  return true;
}

export interface OpenFromRoute<T> {
  search: WritableSignal<string>;
  from?: WritableSignal<string>;
  to?: WritableSignal<string>;
  /** Other filters kept in the address (`urlParam(...)`). */
  extra?: UrlParam[];
  /** The loaded rows; the action runs once the named document is among them. */
  rows: Signal<readonly T[]>;
  numberOf: (row: T) => string | null | undefined;
  view?: (row: T) => void;
  edit?: (row: T) => void;
  print?: (row: T) => void;
}

/**
 * Keeps a document list's filters in its address, both ways:
 * - reading: `?q=`, `?from=`/`?to=` and any `extra` filters are applied on arrival
 *   (see `filtersFromParams`), so a reload, the Back button or a shared link shows
 *   the same list;
 * - writing: changing the search box, dates or extra filters rewrites the
 *   address in place (`replaceUrl`, so history is not flooded), leaving defaults out;
 * - `?open=view|edit|print`: once the document named by `?q=` has loaded, the action
 *   runs a single time and `open` is dropped from the address. The command palette builds
 *   these links; the screen still checks permissions (its handlers sit behind the same
 *   buttons, and the API enforces them).
 *
 * Call from a field initializer declared **after** the signals it is given.
 */
export function openFromRoute<T>(options: OpenFromRoute<T>): true {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const pending = signal<{ number: string; action: OpenAction } | null>(null);
  const defaults = {
    from: options.from ? untracked(options.from) : undefined,
    to: options.to ? untracked(options.to) : undefined,
    extra: Object.fromEntries((options.extra ?? []).map((param) => [param.key, param.fallback])),
  };

  /** Set while the screen rewrites its own address, so that echo is not applied back over newer typing. */
  let ownWrite = false;

  route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
    if (ownWrite) {
      ownWrite = false;
      return;
    }
    const wanted = filtersFromParams(params, { from: options.from ? untracked(options.from) : undefined });
    options.search.set(wanted.q ?? '');
    if (wanted.from && options.from) options.from.set(wanted.from);
    if (wanted.to && options.to) options.to.set(wanted.to);
    for (const param of options.extra ?? []) {
      const value = params.get(param.key);
      if (value !== null) param.write(value);
    }
    const action = params.get('open') as OpenAction | null;
    if (wanted.q && action && ACTIONS.includes(action)) {
      // A document link must show its document: filters it does not name go back to "all".
      for (const param of options.extra ?? []) if (params.get(param.key) === null) param.write(param.fallback);
      pending.set({ number: wanted.q.toUpperCase(), action });
    }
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

  // Write the filters back to the address, a moment after the last change.
  let timer: ReturnType<typeof setTimeout> | undefined;
  inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  effect(() => {
    const next = paramsFromFilters(
      {
        q: options.search(),
        from: options.from?.(),
        to: options.to?.(),
        extra: Object.fromEntries((options.extra ?? []).map((param) => [param.key, param.read()])),
      },
      defaults,
    );
    clearTimeout(timer);
    timer = setTimeout(() => {
      const current = route.snapshot.queryParamMap;
      const changed = Object.entries(next).some(([key, value]) => current.get(key) !== value);
      // While an `open` action waits for its row, leave the address alone.
      if (!changed || untracked(pending)) return;
      ownWrite = true;
      const settle = () => (ownWrite = false);
      // The echo arrives during the navigation; clear the flag afterwards anyway, in case it was cancelled.
      router.navigate([], { relativeTo: route, queryParams: next, queryParamsHandling: 'merge', replaceUrl: true }).then(settle, settle);
    }, WRITE_DELAY_MS);
  });
  return true;
}
