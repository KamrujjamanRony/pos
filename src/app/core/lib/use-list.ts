import { signal } from "@angular/core";
import { isBackgroundRefresh } from "./live-refresh";

/**
 * The loading/rows/error triple every list screen needs, with a guard so a slow
 * response from an earlier filter cannot overwrite a newer one. A background
 * reload (a poll, or returning to the tab) is quiet: the rows stay on screen,
 * with no skeleton, and a failure leaves them in place.
 */
export class ListStore<T, F = Record<string, unknown>> {
  readonly rows = signal<T[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  private token = 0;

  constructor(private readonly loader: (filter: F) => Promise<T[]>) {}

  async load(filter: F = {} as F): Promise<T[]> {
    const current = ++this.token;
    const quiet = isBackgroundRefresh();
    if (!quiet) {
      this.loading.set(true);
      this.error.set(null);
    }
    try {
      const result = (await this.loader(filter)) ?? [];
      if (current === this.token) {
        this.rows.set(result);
        this.error.set(null);
      }
      return result;
    } catch (failure) {
      if (current === this.token && !quiet) {
        this.error.set(failure instanceof Error ? failure.message : "Could not load the list.");
        this.rows.set([]);
      }
      return [];
    } finally {
      if (current === this.token) this.loading.set(false);
    }
  }

  /** Optimistically drop a row after a successful delete. */
  removeWhere(predicate: (row: T) => boolean): void {
    this.rows.update((current) => current.filter((row) => !predicate(row)));
  }
}
