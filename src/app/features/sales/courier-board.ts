import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, hueOf, initials, shortDate, sum, today } from '@/lib/format';
import { COURIER_CONDITIONS, type SalesEntry } from '@/lib/models';
import { hasSuperAdminClaim } from '@/lib/session';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiBadge, UiEmpty, UiPageHeader, UiSkeleton, type Tone } from '@/ui/primitives';

const DOT: Record<Tone, string> = {
  brand: 'bg-brand',
  pos: 'bg-pos',
  neg: 'bg-neg',
  warn: 'bg-warn',
  info: 'bg-info',
  neutral: 'bg-faint',
};

const labelOf = (value: number) => COURIER_CONDITIONS.find((c) => c.value === value)?.label ?? 'Next';

function swatch(name: string): string {
  return `linear-gradient(135deg, oklch(0.5 0.14 ${hueOf(name)}), oklch(0.44 0.17 ${(hueOf(name) + 40) % 360}))`;
}

@Component({
  selector: 'app-courier-board',
  imports: [UiButton, UiFilterBar, UiIcon, UiBadge, UiEmpty, UiPageHeader, UiSkeleton],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="truck" title="Courier board" subtitle="Every parcel out with a courier, and where it has got to." />

      @if (ownRecordsOnly) {
        <p class="flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted" role="note">
          <ui-icon name="info" [size]="15" class="mt-0.5 shrink-0 text-info" />
          <span>This list shows only the parcels on invoices you created; the server limits it for your account. Reports and the dashboard cover the whole company.</span>
        </p>
      }

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        [exportable]="false"
        searchLabel="Find a parcel"
        placeholder="Invoice number or customer…"
        (refresh)="reload()"
        (printed)="printPdf()"
      />

      <div class="grid gap-4 lg:grid-cols-4">
        @for (column of board(); track column.value) {
          <section class="surface-card flex flex-col overflow-hidden" [attr.aria-label]="column.label">
            <header class="flex items-center gap-2.5 border-b border-line px-3.5 py-3">
              <span [class]="'size-2 rounded-full ' + dot[column.tone]" aria-hidden="true"></span>
              <h2 class="flex-1 text-[13px] font-semibold text-ink">{{ column.label }}</h2>
              <ui-badge [tone]="column.tone">{{ column.rows.length }}</ui-badge>
            </header>

            <div class="min-h-32 flex-1 space-y-2.5 p-3">
              @if (store.loading()) {
                <ui-skeleton [count]="3" [height]="76" />
              } @else {
                @for (row of column.rows; track row.id; let i = $index) {
                  <article class="stagger rounded-xl border border-line bg-surface-2/50 p-3 transition-shadow hover:shadow-card" [style.--i]="i">
                    <div class="flex items-start gap-2.5">
                      <span
                        class="grid size-8 shrink-0 place-items-center rounded-lg text-[11px] font-semibold text-white"
                        [style.background]="swatch(row.customerName ?? '')"
                        >{{ initials(row.customerName ?? 'W') }}</span
                      >
                      <div class="min-w-0 flex-1">
                        <p class="truncate text-[13px] font-medium text-ink">{{ row.customerName || 'Walk-in' }}</p>
                        <p class="font-mono text-[11.5px] text-brand-text">{{ row.invoiceNo }}</p>
                      </div>
                    </div>

                    <dl class="mt-2 flex items-center justify-between text-[11.5px]">
                      <div>
                        <dt class="sr-only">Dispatched</dt>
                        <dd class="text-faint">{{ shortDate(row.invoiceDate) }}{{ row.courierName ? ' · ' + row.courierName : '' }}</dd>
                      </div>
                      <div class="text-right">
                        <dt class="sr-only">Net amount</dt>
                        <dd class="num font-semibold text-ink">{{ currency(row.netAmount) }}</dd>
                      </div>
                    </dl>

                    <div class="mt-2.5 flex gap-1.5">
                      @if (column.value > 1) {
                        <ui-button
                          can="edit"
                          variant="ghost"
                          size="sm"
                          icon="chevronLeft"
                          [ariaLabel]="'Move ' + row.invoiceNo + ' back'"
                          (pressed)="move(row, column.value - 1)"
                        >
                          Back
                        </ui-button>
                      }
                      @if (column.value < 4) {
                        <ui-button
                          can="edit"
                          variant="soft"
                          size="sm"
                          trailingIcon="chevronRight"
                          [ariaLabel]="'Move ' + row.invoiceNo + ' to ' + labelOf(column.value + 1)"
                          (pressed)="move(row, column.value + 1)"
                        >
                          {{ labelOf(column.value + 1) }}
                        </ui-button>
                      }
                    </div>
                  </article>
                } @empty {
                  <p class="px-2 py-8 text-center text-[12.5px] text-faint">Nothing here.</p>
                }
              }
            </div>
          </section>
        }
      </div>

      @if (!store.loading() && !parcels().length) {
        <ui-empty
          title="No courier parcels in this window"
          message="Invoices with a courier partner and a delivery status show up on this board."
          icon="truck"
        />
      }

      <div class="surface-card flex flex-wrap items-center gap-6 p-4 text-[13px]">
        <p class="text-muted">
          In transit value <span class="num ml-1 font-semibold text-ink">{{ currency(inTransitValue()) }}</span>
        </p>
        <p class="text-muted">
          Delivered <span class="num ml-1 font-semibold text-pos">{{ deliveredCount() }}</span>
        </p>
        <p class="text-muted">
          Returned <span class="num ml-1 font-semibold text-neg">{{ returnedCount() }}</span>
        </p>
        <span class="ml-auto inline-flex items-center gap-1.5 text-faint">
          <ui-icon name="info" [size]="14" />
          Moving a card writes straight to the invoice’s courier status.
        </span>
      </div>
    </div>
  `,
})
export class CourierBoardPage {
  /** The API limits `SalesEntry/Search` to the caller's own invoices unless they are a super admin (KNOWN_ISSUES B3). */
  protected readonly ownRecordsOnly = !hasSuperAdminClaim();
  protected readonly dot = DOT;
  protected readonly currency = currency;
  protected readonly shortDate = shortDate;
  protected readonly initials = initials;
  protected readonly swatch = swatch;
  protected readonly labelOf = labelOf;

  protected readonly store = new ListStore<SalesEntry>((filter) => posApi.sales.search(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -30));
  protected readonly to = signal(today());

  protected readonly parcels = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) => (row.courierCondition ?? 0) > 0)
      .filter((row) => (needle ? `${row.invoiceNo} ${row.customerName}`.toLowerCase().includes(needle) : true));
  });

  protected readonly board = computed(() =>
    COURIER_CONDITIONS.map((condition) => ({
      ...condition,
      tone: condition.tone as Tone,
      rows: this.parcels().filter((row) => row.courierCondition === condition.value),
    })),
  );

  protected readonly inTransitValue = computed(() =>
    sum(
      this.parcels().filter((row) => row.courierCondition === 1 || row.courierCondition === 2),
      (row) => row.netAmount ?? 0,
    ),
  );
  protected readonly deliveredCount = computed(() => this.parcels().filter((row) => row.courierCondition === 3).length);
  protected readonly returnedCount = computed(() => this.parcels().filter((row) => row.courierCondition === 4).length);

  constructor() {
    effect(() => {
      this.from();
      this.to();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to() });
  }

  protected async move(row: SalesEntry, condition: number): Promise<void> {
    // Optimistic: the card moves across immediately, then we persist.
    const previous = row.courierCondition;
    const setCondition = (value: number) =>
      this.store.rows.update((rows) =>
        rows.map((candidate) => (candidate.id === row.id ? { ...candidate, courierCondition: value } : candidate)),
      );
    setCondition(condition);
    try {
      await posApi.updateCourierCondition(row.id, condition);
      toast.success('Status updated', `${row.invoiceNo} is now ${labelOf(condition).toLowerCase()}.`);
    } catch {
      setCondition(previous);
    }
  }

  /** A picking list: one section per courier stage, in board order. */
  protected printPdf(): void {
    const parcels = this.parcels();
    print.report({
      title: 'Courier board',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'courier-board',
      filters: [{ label: 'Search', value: this.search() || 'All parcels' }],
      summary: [
        { label: 'Parcels', value: String(parcels.length) },
        { label: 'In transit value', value: currency(this.inTransitValue()) },
        { label: 'Delivered', value: String(this.deliveredCount()) },
        { label: 'Returned', value: String(this.returnedCount()) },
      ],
      sections: this.board().map((column) => ({
        heading: `${column.label} (${column.rows.length})`,
        columns: [
          { key: 'Invoice', align: 'left' as const },
          { key: 'Date', align: 'left' as const },
          { key: 'Customer', align: 'left' as const },
          { key: 'Courier', align: 'left' as const },
          { key: 'Net', align: 'right' as const },
        ],
        rows: column.rows.map((row) => ({
          Invoice: row.invoiceNo,
          Date: row.invoiceDate,
          Customer: row.customerName || 'Walk-in',
          Courier: row.courierName ?? '—',
          Net: row.netAmount ?? 0,
        })),
        totals: { Net: sum(column.rows, (row) => row.netAmount ?? 0) },
        emptyMessage: `Nothing ${column.label.toLowerCase()}.`,
      })),
    });
  }
}
