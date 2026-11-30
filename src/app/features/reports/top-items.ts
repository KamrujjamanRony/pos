import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, downloadCsv, money, sum, today } from '@/lib/format';
import { lookup, lookups } from '@/lib/lookups';
import type { TopItemRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { ListStore } from '@/lib/use-list';
import { UiColumns, UiDonut, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiSegmented } from '@/ui/overlays';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

type RankBy = 'Value' | 'Quantity';

const RANK_OPTIONS = [
  { value: 'Value' as RankBy, label: 'By value' },
  { value: 'Quantity' as RankBy, label: 'By quantity' },
];

@Component({
  selector: 'app-top-items-report',
  imports: [UiColumns, UiDonut, UiFilterBar, UiSegmented, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="sparkles" title="Top items" subtitle="What actually sells, ranked by value or by units moved.">
        <ui-segmented [options]="rankOptions" [(value)]="rankBy" ariaLabel="Rank by" />
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Items sold" [value]="rows().length" format="integer" icon="tag" [series]="1" />
        <ui-stat label="Units moved" [value]="units()" format="integer" icon="box" [series]="3" />
        <ui-stat label="Revenue" [value]="revenue()" prefix="৳" icon="money" [series]="6" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find an item"
        placeholder="Item name or code…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-32">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="ti-top">Show top</label>
          <select id="ti-top" class="ctl" [value]="top()" (change)="top.set(+$any($event.target).value || 10)">
            <option [value]="10">10</option>
            <option [value]="20">20</option>
            <option [value]="50">50</option>
          </select>
        </div>
      </ui-filter-bar>

      <div class="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
        <ui-card [heading]="chartTitle()" subheading="Highest first" icon="chart" [padded]="false">
          <div class="p-4">
            @if (store.loading()) {
              <ui-skeleton [count]="1" [height]="260" />
            } @else if (series().length) {
              <ui-columns [data]="series()" [height]="270" color="var(--viz-1)" [format]="chartFormat()" [ariaLabel]="chartTitle()" />
            } @else {
              <ui-empty title="Nothing sold in this window" icon="box" />
            }
          </div>
        </ui-card>
        <ui-card heading="Share of the top ten" icon="pie">
          @if (store.loading()) {
            <ui-skeleton [count]="5" [height]="24" />
          } @else if (rows().length) {
            <ui-donut [data]="shareSeries()" caption="Revenue" />
          } @else {
            <ui-empty title="No data" icon="pie" />
          }
        </ui-card>
      </div>

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="15"
        [trackBy]="trackRow"
        emptyTitle="No item sales"
        emptyMessage="Widen the date range to include days with sales."
      />
    </div>
  `,
})
export class TopItemsReportPage {
  protected readonly rankOptions = RANK_OPTIONS;
  protected readonly trackRow = (row: TopItemRow) => row.itemId;
  private readonly items = lookup('items');
  protected readonly store = new ListStore<TopItemRow>((filter) => posApi.topItems(filter));

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -29));
  protected readonly to = signal(today());
  protected readonly rankBy = signal<RankBy>('Value');
  protected readonly top = signal(10);

  protected readonly rows = this.store.rows;
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.rows().filter((row) => (needle ? `${row.itemName} ${row.itemCode}`.toLowerCase().includes(needle) : true));
  });
  protected readonly units = computed(() => sum(this.rows(), (row) => row.quantity));
  protected readonly revenue = computed(() => sum(this.rows(), (row) => row.amount));
  protected readonly chartTitle = computed(() => (this.rankBy() === 'Value' ? 'Revenue by item' : 'Units by item'));
  protected readonly series = computed<Point[]>(() =>
    this.rows()
      .slice(0, 12)
      .map((row) => ({ label: row.itemName.slice(0, 10), value: this.rankBy() === 'Value' ? row.amount : row.quantity })),
  );
  protected readonly shareSeries = computed<Point[]>(() =>
    this.rows()
      .slice(0, 10)
      .map((row) => ({ label: row.itemName, value: row.amount })),
  );
  protected readonly chartFormat = computed<(value: number) => string>(() =>
    this.rankBy() === 'Value' ? (value: number) => money(value) : (value: number) => `${value} units`,
  );

  protected readonly columns = computed<Column<TopItemRow>[]>(() => {
    const revenue = this.revenue();
    return [
      { key: 'itemCode', header: 'Code', value: (row) => row.itemCode, kind: 'mono', width: '110px' },
      { key: 'itemName', header: 'Item', value: (row) => row.itemName, kind: 'strong', sub: (row) => this.categoryOf(row.itemId) },
      { key: 'quantity', header: 'Units', value: (row) => row.quantity, kind: 'number', align: 'right' },
      { key: 'amount', header: 'Revenue', value: (row) => row.amount, kind: 'money', align: 'right' },
      {
        key: 'share',
        header: 'Share',
        value: (row) => row.amount / (revenue || 1),
        display: (row) => `${((row.amount / (revenue || 1)) * 100).toFixed(1)}%`,
        align: 'right',
        hideOnMobile: true,
      },
    ];
  });

  constructor() {
    void lookups.ensure();
    // Re-query whenever the window, the ranking or the "top N" changes.
    effect(() => {
      this.from();
      this.to();
      this.top();
      this.rankBy();
      untracked(() => this.reload());
    });
  }

  private categoryOf(itemId: number): string {
    return this.items().find((item) => item.id === itemId)?.categoryName ?? '';
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to(), top: this.top(), rankBy: this.rankBy() });
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Code: row.itemCode,
      Item: row.itemName,
      Category: this.categoryOf(row.itemId),
      Units: row.quantity,
      Revenue: row.amount,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('top-items', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Top items',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'top-items',
      filters: [
        { label: 'Showing', value: `Top ${this.top()}` },
        { label: 'Search', value: this.search() || 'All items' },
      ],
      summary: [
        { label: 'Items sold', value: String(this.rows().length) },
        { label: 'Units moved', value: String(this.units()) },
        { label: 'Revenue', value: currency(this.revenue()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { Units: sum(filtered, (row) => row.quantity), Revenue: sum(filtered, (row) => row.amount) },
          emptyMessage: 'Nothing sold in this window.',
        },
      ],
    });
  }
}
