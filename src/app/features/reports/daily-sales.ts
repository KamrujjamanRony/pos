import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, downloadCsv, shortDate, sum, today } from '@/lib/format';
import type { DailySalesRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { ListStore } from '@/lib/use-list';
import { UiColumns, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiSegmented } from '@/ui/overlays';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

type Measure = 'netAmount' | 'received' | 'due';

const MEASURES = [
  { value: 'netAmount' as Measure, label: 'Net' },
  { value: 'received' as Measure, label: 'Received' },
  { value: 'due' as Measure, label: 'Due (unadjusted)' },
];

const CHART_TITLE: Record<Measure, string> = {
  netAmount: 'Net sales by day',
  received: 'Cash received by day',
  due: 'Due raised by day (not adjusted for later receipts)',
};

const COLUMNS: Column<DailySalesRow>[] = [
  { key: 'date', header: 'Date', value: (row) => row.date, kind: 'date' },
  { key: 'invoiceCount', header: 'Invoices', value: (row) => row.invoiceCount, kind: 'number', align: 'right' },
  { key: 'grossAmount', header: 'Gross', value: (row) => row.grossAmount, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'discount', header: 'Discount', value: (row) => row.discount, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'netAmount', header: 'Net', value: (row) => row.netAmount, kind: 'money', align: 'right' },
  { key: 'received', header: 'Received', value: (row) => row.received, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'due', header: 'Due (unadjusted)', value: (row) => row.due, kind: 'money', align: 'right' },
];

@Component({
  selector: 'app-daily-sales-report',
  imports: [UiColumns, UiFilterBar, UiIcon, UiSegmented, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="chart" title="Daily sales" subtitle="Invoice count and value for each trading day in the window.">
        <ui-segmented [options]="measures" [(value)]="measure" ariaLabel="Chart measure" />
      </ui-page-header>

      <p class="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft px-3.5 py-2.5 text-[12.5px] text-ink" role="note">
        <ui-icon name="alert" [size]="15" class="mt-0.5 shrink-0 text-warn" />
        <span><strong>Not for settlement.</strong> "Due" here is the amount left unpaid when each invoice was made. The server does not reduce it for receipts recorded later, so it can be higher than what customers really owe. Use the Sales invoices list or the Party ledger for current balances.</span>
      </p>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Invoices" [value]="invoiceCount()" format="integer" icon="receipt" [series]="1" />
        <ui-stat label="Net sales" [value]="net()" prefix="৳" icon="money" [series]="3" [trend]="trend()" />
        <ui-stat label="Received" [value]="received()" prefix="৳" icon="wallet" [series]="6" />
        <ui-stat label="Due (unadjusted)" [value]="due()" prefix="৳" icon="alert" [series]="2" [upIsGood]="false" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Filter days"
        placeholder="Search by date…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-card [heading]="chartTitle()" subheading="One column per trading day" icon="chart" [padded]="false">
        <div class="p-4">
          @if (store.loading()) {
            <ui-skeleton [count]="1" [height]="240" />
          } @else if (series().length) {
            <ui-columns [data]="series()" [height]="250" color="var(--viz-1)" [ariaLabel]="chartTitle()" />
          } @else {
            <ui-empty title="No sales in this window" icon="receipt" />
          }
        </div>
      </ui-card>

      <ui-table
        [rows]="rows()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="15"
        [trackBy]="trackRow"
        emptyTitle="No trading days"
        emptyMessage="Widen the date range to include days with sales."
      />
    </div>
  `,
})
export class DailySalesReportPage {
  protected readonly measures = MEASURES;
  protected readonly columns = COLUMNS;
  protected readonly trackRow = (row: DailySalesRow) => row.date;
  protected readonly store = new ListStore<DailySalesRow>((filter) => posApi.dailySales(filter));

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -29));
  protected readonly to = signal(today());
  protected readonly measure = signal<Measure>('netAmount');

  protected readonly rows = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? row.date.includes(needle) : true));
  });
  protected readonly invoiceCount = computed(() => sum(this.rows(), (row) => row.invoiceCount));
  protected readonly net = computed(() => sum(this.rows(), (row) => row.netAmount));
  protected readonly received = computed(() => sum(this.rows(), (row) => row.received));
  protected readonly due = computed(() => sum(this.rows(), (row) => row.due));
  protected readonly trend = computed(() => this.rows().slice(-12).map((row) => row.netAmount));
  protected readonly chartTitle = computed(() => CHART_TITLE[this.measure()]);
  protected readonly series = computed<Point[]>(() =>
    this.rows().map((row) => ({ label: shortDate(row.date), value: row[this.measure()] })),
  );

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

  private reportRows() {
    return this.rows().map((row) => ({
      Date: row.date,
      Invoices: row.invoiceCount,
      Gross: row.grossAmount,
      Discount: row.discount,
      Net: row.netAmount,
      Received: row.received,
      'Due (unadjusted)': row.due,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('daily-sales', this.reportRows());
  }

  protected printReport(): void {
    const rows = this.rows();
    print.report({
      title: 'Daily sales',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'daily-sales',
      filters: [{ label: 'Search', value: this.search() || 'All days' }],
      summary: [
        { label: 'Invoices', value: String(this.invoiceCount()) },
        { label: 'Net sales', value: currency(this.net()) },
        { label: 'Received', value: currency(this.received()) },
        { label: 'Due (unadjusted)', value: currency(this.due()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Invoices: this.invoiceCount(),
            Gross: sum(rows, (row) => row.grossAmount),
            Discount: sum(rows, (row) => row.discount),
            Net: this.net(),
            Received: this.received(),
            'Due (unadjusted)': this.due(),
          },
          emptyMessage: 'No trading days in this window.',
        },
      ],
    });
  }
}
