import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, downloadCsv, percent, sum, today } from '@/lib/format';
import type { GrossProfitRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { ListStore } from '@/lib/use-list';
import { UiColumns, UiMeter, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

const COLUMNS: Column<GrossProfitRow>[] = [
  { key: 'itemCode', header: 'Code', value: (row) => row.itemCode, kind: 'mono', width: '120px', hideOnMobile: true },
  { key: 'itemName', header: 'Item', value: (row) => row.itemName, kind: 'strong', sub: (row) => row.categoryName },
  { key: 'quantity', header: 'Units', value: (row) => row.quantity, kind: 'number', align: 'right', hideOnMobile: true },
  { key: 'salesAmount', header: 'Sales', value: (row) => row.salesAmount, kind: 'money', align: 'right' },
  { key: 'costAmount', header: 'Cost', value: (row) => row.costAmount, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'profit', header: 'Profit', value: (row) => row.profit, kind: 'money', align: 'right' },
  {
    key: 'marginPercent',
    header: 'Margin',
    value: (row) => row.marginPercent,
    display: (row) => `${row.marginPercent.toFixed(1)}%`,
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.marginPercent >= 15 ? 'pos' : row.marginPercent >= 8 ? 'warn' : 'neg'),
  },
];

/** `Report/GrossProfit` answers one row per item sold in the period. */
@Component({
  selector: 'app-gross-profit-report',
  imports: [UiColumns, UiMeter, UiFilterBar, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="trendUp"
        title="Gross profit"
        subtitle="Each item's sales against the cost of what went out of the door."
      />

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Sales" [value]="sales()" prefix="৳" icon="receipt" [series]="1" />
        <ui-stat label="Cost of goods" [value]="cost()" prefix="৳" icon="truck" [series]="2" [upIsGood]="false" />
        <ui-stat label="Gross profit" [value]="profit()" prefix="৳" icon="trendUp" [series]="3" />
        <ui-stat label="Average margin" [value]="margin()" format="percent" icon="percent" [series]="6" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find an item"
        placeholder="Item, code or category…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <div class="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <ui-card heading="Profit by item" subheading="The twelve items that earned the most" icon="chart" [padded]="false">
          <div card-actions class="hidden text-right sm:block">
            <p class="text-[11px] tracking-wide text-faint uppercase">Top earner</p>
            <p class="max-w-48 truncate text-[13px] font-semibold text-ink">
              {{ best() ? best()!.itemName + ' · ' + currency(best()!.profit) : '—' }}
            </p>
          </div>
          <div class="p-4">
            @if (store.loading()) {
              <ui-skeleton [count]="1" [height]="240" />
            } @else if (series().length) {
              <ui-columns [data]="series()" [height]="250" color="var(--viz-3)" ariaLabel="Gross profit by item" />
            } @else {
              <ui-empty title="No sales in this window" icon="chart" />
            }
          </div>
        </ui-card>

        <ui-card heading="Margin band" subheading="Best margins, against the period average" icon="target">
          @if (store.loading()) {
            <ui-skeleton [count]="5" [height]="28" />
          } @else if (topMargins().length) {
            <ul class="space-y-3">
              @for (row of topMargins(); track row.itemId; let i = $index) {
                <li class="stagger flex items-center gap-3" [style.--i]="i">
                  <span class="w-28 shrink-0 truncate text-[12.5px] text-muted" [title]="row.itemName">{{ row.itemName }}</span>
                  <ui-meter
                    class="block w-full"
                    [value]="row.marginPercent"
                    [max]="maxMargin()"
                    [color]="row.marginPercent >= margin() ? 'var(--viz-3)' : 'var(--viz-4)'"
                    [ariaLabel]="'Margin on ' + row.itemName"
                  />
                  <span class="num w-16 shrink-0 text-right text-[12.5px] font-medium text-ink">{{
                    percent(row.marginPercent)
                  }}</span>
                </li>
              }
            </ul>
          } @else {
            <ui-empty title="No margins to compare" icon="target" />
          }
        </ui-card>
      </div>

      <ui-table
        [rows]="rows()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="15"
        [trackBy]="trackRow"
        [initialSort]="{ key: 'profit', direction: 'desc' }"
        emptyTitle="Nothing sold"
        emptyMessage="Widen the date range to include days with sales."
      />
    </div>
  `,
})
export class GrossProfitReportPage {
  protected readonly columns = COLUMNS;
  protected readonly currency = currency;
  protected readonly percent = percent;
  protected readonly trackRow = (row: GrossProfitRow) => row.itemId;
  protected readonly store = new ListStore<GrossProfitRow>((filter) => posApi.grossProfit(filter));

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -29));
  protected readonly to = signal(today());

  protected readonly rows = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) =>
        needle ? `${row.itemName} ${row.itemCode} ${row.categoryName}`.toLowerCase().includes(needle) : true,
      );
  });
  protected readonly sales = computed(() => sum(this.rows(), (row) => row.salesAmount));
  protected readonly cost = computed(() => sum(this.rows(), (row) => row.costAmount));
  protected readonly profit = computed(() => sum(this.rows(), (row) => row.profit));
  protected readonly margin = computed(() => (this.sales() ? (this.profit() / this.sales()) * 100 : 0));
  private readonly byProfit = computed(() => [...this.rows()].sort((a, b) => b.profit - a.profit));
  protected readonly series = computed<Point[]>(() =>
    this.byProfit()
      .slice(0, 12)
      .map((row) => ({ label: row.itemName.slice(0, 12), value: row.profit })),
  );
  protected readonly topMargins = computed(() =>
    [...this.rows()].sort((a, b) => b.marginPercent - a.marginPercent).slice(0, 8),
  );
  protected readonly maxMargin = computed(() => Math.max(1, ...this.rows().map((row) => row.marginPercent)));
  protected readonly best = computed(() => this.byProfit()[0]);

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
      Code: row.itemCode,
      Item: row.itemName,
      Category: row.categoryName,
      Units: row.quantity,
      Sales: row.salesAmount,
      Cost: row.costAmount,
      Profit: row.profit,
      'Margin %': Math.round(row.marginPercent * 10) / 10,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('gross-profit', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Gross profit',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'gross-profit',
      landscape: true,
      filters: [{ label: 'Search', value: this.search() || 'All items' }],
      summary: [
        { label: 'Sales', value: currency(this.sales()) },
        { label: 'Cost of goods', value: currency(this.cost()) },
        { label: 'Gross profit', value: currency(this.profit()) },
        { label: 'Average margin', value: percent(this.margin()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { Sales: this.sales(), Cost: this.cost(), Profit: this.profit() },
          emptyMessage: 'Nothing was sold in this window.',
        },
      ],
    });
  }
}
