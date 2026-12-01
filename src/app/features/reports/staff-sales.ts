import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, downloadCsv, money, sum, today } from '@/lib/format';
import { isBackgroundRefresh } from '@/lib/live-refresh';
import type { StaffSalesRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { UiColumns, UiMeter, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon, type IconName } from '@/ui/icon';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';

@Component({
  selector: 'app-ranked-list',
  imports: [UiIcon, UiMeter],
  // The component renders its own <ul>: a custom element between <ul> and <li> breaks the list (axe list/listitem).
  template: `
    <ul class="space-y-3 border-t border-line p-4">
    @for (row of rows(); track row.id; let i = $index) {
      <li class="stagger flex items-center gap-3" [style.--i]="i">
        <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-[12px] font-semibold text-muted">
          @if (icon(); as glyph) {
            <ui-icon [name]="glyph" [size]="14" />
          } @else {
            {{ i + 1 }}
          }
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline justify-between gap-3">
            <p class="truncate text-[13.5px] font-medium text-ink">{{ row.name }}</p>
            <p class="num shrink-0 text-[13px] font-semibold text-ink">{{ money(row.amount) }}</p>
          </div>
          <div class="mt-1.5 flex items-center gap-2.5">
            <ui-meter class="block w-full" [value]="row.amount" [max]="max()" [color]="color()" [ariaLabel]="row.name + ' share'" />
            <span class="num w-20 shrink-0 text-right text-[11.5px] text-faint">{{ row.invoiceCount }} invoices</span>
          </div>
        </div>
      </li>
    } @empty {
      <li class="py-6 text-center text-[13px] text-faint">Nothing to rank yet.</li>
    }
    </ul>
  `,
  host: { class: 'contents' },
})
export class RankedList {
  readonly rows = input.required<StaffSalesRow[]>();
  readonly color = input.required<string>();
  readonly icon = input<IconName | null>(null);
  protected readonly money = money;
  protected readonly max = computed(() => Math.max(1, ...this.rows().map((row) => row.amount)));
}

@Component({
  selector: 'app-staff-sales-report',
  imports: [RankedList, UiColumns, UiFilterBar, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="users"
        title="Staff & referral performance"
        subtitle="Who is closing the sales, and where the customers came from."
      />

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Total attributed" [value]="totalSales()" prefix="৳" icon="money" [series]="1" />
        <ui-stat label="Active sellers" [value]="employees().length" format="integer" icon="briefcase" [series]="3" />
        <ui-stat label="Referral sources" [value]="referrals().length" format="integer" icon="compass" [series]="6" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a name"
        placeholder="Employee or referral source…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <div class="grid gap-4 xl:grid-cols-2">
        <ui-card heading="Sales by employee" subheading="Ranked by attributed value" icon="briefcase" [padded]="false">
          <div class="p-4">
            @if (loading()) {
              <ui-skeleton [count]="1" [height]="220" />
            } @else if (employeeSeries().length) {
              <ui-columns [data]="employeeSeries()" [height]="230" color="var(--viz-1)" ariaLabel="Sales by employee" />
            } @else {
              <ui-empty title="No attributed sales" icon="briefcase" />
            }
          </div>
          <app-ranked-list [rows]="filteredEmployees()" color="var(--viz-1)" />
        </ui-card>

        <ui-card heading="Sales by referral source" subheading="Where the business comes from" icon="compass" [padded]="false">
          <div class="p-4">
            @if (loading()) {
              <ui-skeleton [count]="1" [height]="220" />
            } @else if (referralSeries().length) {
              <ui-columns [data]="referralSeries()" [height]="230" color="var(--viz-3)" ariaLabel="Sales by referral source" />
            } @else {
              <ui-empty title="No referral data" icon="compass" />
            }
          </div>
          <app-ranked-list [rows]="filteredReferrals()" color="var(--viz-3)" icon="compass" />
        </ui-card>
      </div>
    </div>
  `,
})
export class StaffSalesReportPage {
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -29));
  protected readonly to = signal(today());
  protected readonly loading = signal(true);
  protected readonly employees = signal<StaffSalesRow[]>([]);
  protected readonly referrals = signal<StaffSalesRow[]>([]);

  /** A slow answer for an earlier range or a poll must not overwrite a newer one. */
  private latestLoad = 0;

  private readonly byName = (row: StaffSalesRow) => {
    const needle = this.search().toLowerCase();
    return needle ? row.name.toLowerCase().includes(needle) : true;
  };
  protected readonly filteredEmployees = computed(() => this.employees().filter(this.byName));
  protected readonly filteredReferrals = computed(() => this.referrals().filter(this.byName));
  protected readonly totalSales = computed(() => sum(this.employees(), (row) => row.amount));
  protected readonly employeeSeries = computed<Point[]>(() =>
    this.employees()
      .slice(0, 10)
      .map((row) => ({ label: row.name.split(' ')[0], value: row.amount })),
  );
  protected readonly referralSeries = computed<Point[]>(() =>
    this.referrals()
      .slice(0, 10)
      .map((row) => ({ label: row.name.slice(0, 10), value: row.amount })),
  );

  constructor() {
    effect(() => {
      this.from();
      this.to();
      untracked(() => void this.reload());
    });
  }

  protected async reload(): Promise<void> {
    const call = ++this.latestLoad;
    if (!isBackgroundRefresh()) this.loading.set(true);
    const filter = { fromDate: this.from(), toDate: this.to() };
    try {
      const [staff, referred] = await Promise.all([posApi.employeeSales(filter), posApi.referredSales(filter)]);
      if (call !== this.latestLoad) return;
      this.employees.set(staff ?? []);
      this.referrals.set(referred ?? []);
    } catch {
      /* surfaced by the transport */
    } finally {
      if (call === this.latestLoad) this.loading.set(false);
    }
  }

  private rowsOf(type: string, rows: StaffSalesRow[]) {
    return rows.map((row) => ({ Type: type, Name: row.name, Invoices: row.invoiceCount, Amount: row.amount }));
  }

  protected exportCsv(): void {
    downloadCsv('staff-and-referral-sales', [
      ...this.rowsOf('Employee', this.filteredEmployees()),
      ...this.rowsOf('Referral', this.filteredReferrals()),
    ]);
  }

  protected printReport(): void {
    const employees = this.filteredEmployees();
    const referrals = this.filteredReferrals();
    print.report({
      title: 'Staff & referral performance',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'staff-and-referral-sales',
      filters: [{ label: 'Search', value: this.search() || 'Everyone' }],
      summary: [
        { label: 'Total attributed', value: currency(this.totalSales()) },
        { label: 'Active sellers', value: String(this.employees().length) },
        { label: 'Referral sources', value: String(this.referrals().length) },
      ],
      sections: [
        {
          heading: 'By employee',
          rows: this.rowsOf('Employee', employees),
          totals: { Invoices: sum(employees, (row) => row.invoiceCount), Amount: sum(employees, (row) => row.amount) },
          emptyMessage: 'No employee sales in this window.',
        },
        {
          heading: 'By referral source',
          rows: this.rowsOf('Referral', referrals),
          totals: { Invoices: sum(referrals, (row) => row.invoiceCount), Amount: sum(referrals, (row) => row.amount) },
          emptyMessage: 'No referred sales in this window.',
        },
      ],
    });
  }
}
