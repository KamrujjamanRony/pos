import { Component, computed, signal } from '@angular/core';
import { checkConnection, connection, RECHECK_MS, type ConnectionState } from '@/lib/connection';
import { watch } from '@/lib/store';
import { UiIcon } from '@/ui/icon';

const MESSAGES: Record<Exclude<ConnectionState, 'ok'>, string> = {
  offline: 'You are offline. Nothing can be saved until the connection returns.',
  'api-down': 'The POS server is not answering. Nothing can be saved until it is back.',
  'db-down': 'The POS server is up but its database is not. Nothing can be saved until it is back.',
};

/**
 * The warning under the top bar while the API or its database is down
 * (`core/lib/connection.ts` decides when). The status region is always in the
 * page so screen readers announce the warning when it appears.
 */
@Component({
  selector: 'app-connection-banner',
  imports: [UiIcon],
  template: `
    <div role="status">
      @if (message(); as text) {
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-warn-soft px-4 py-2 text-[13px] text-warn sm:px-6">
          <ui-icon name="alert" [size]="15" />
          <p class="min-w-0 flex-1 font-medium">
            {{ text }} <span class="font-normal">Checking again every {{ seconds }} seconds.</span>
          </p>
          <button
            type="button"
            class="rounded-lg border border-current px-2.5 py-1 text-[12px] font-semibold transition hover:bg-surface disabled:opacity-60"
            [disabled]="checking()"
            (click)="recheck()"
          >
            {{ checking() ? 'Checking…' : 'Check now' }}
          </button>
        </div>
      }
    </div>
  `,
})
export class AppConnectionBanner {
  private readonly status = watch(connection);
  protected readonly checking = signal(false);
  protected readonly seconds = RECHECK_MS / 1000;
  protected readonly message = computed(() => {
    const { state } = this.status();
    return state === 'ok' ? '' : MESSAGES[state];
  });

  protected async recheck(): Promise<void> {
    this.checking.set(true);
    try {
      await checkConnection();
    } finally {
      this.checking.set(false);
    }
  }
}
