import { Component, computed, effect, signal, untracked } from '@angular/core';
import { currency, downloadCsv, prettyDate, sum, today } from '@/lib/format';
import { lookup, lookups } from '@/lib/lookups';
import type { StockRow } from '@/lib/models';
import { withItemCosts } from '@/lib/normalize';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { ListStore } from '@/lib/use-list';
import { UiColumns, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiSegmented } from '@/ui/overlays';
import { UiCard, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

const VIEW_OPTIONS = [
  { value: 'table' as const, label: 'Table', icon: 'list' as const },
  { value: 'chart' as const, label: 'Chart', icon: 'chart' as const },
];

const COLUMNS: Column<StockRow>[] = [
  { key: 'itemCode', header: 'Code', value: (row) => row.itemCode, kind: 'mono', width: '110px' },
  {
    key: 'itemName',
    header: 'Item',
    value: (row) => row.itemName,
    kind: 'strong',
    sub: (row) => `${row.categoryName} · ${row.branchName}`,
  },
  { key: 'opening', header: 'Opening', value: (row) => row.opening, kind: 'number', align: 'right', hideOnMobile: true },
  {
    key: 'purchase',
    header: 'In',
    value: (row) => row.purchase + row.salesReturn + row.transferIn,
    kind: 'number',
    align: 'right',
    hideOnMobile: true,
  },
  {
    key: 'sales',
    header: 'Out',
    value: (row) => row.sales + row.purchaseReturn + row.transferOut,
    kind: 'number',
    align: 'right',
    hideOnMobile: true,
  },
  {
    key: 'balance',
    header: 'Balance',
    value: (row) => row.balance,
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.balance <= 0 ? 'neg' : row.balance <= row.reorderQuantity ? 'warn' : 'pos'),
  },
  { key: 'value', header: 'Value at cost', value: (row) => row.value, kind: 'money', align: 'right' },
];

@Component({
  selector: 'app-stock-balance',
  imports: [UiColumns, UiFilterBar, UiSegmented, UiCard, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="box" title="Stock balance" subtitle="Opening, movement and closing quantity for every item, per branch.">
        <ui-segmented [options]="viewOptions" [(value)]="view" ariaLabel="Stock view" />
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Distinct items" [value]="itemCount()" format="integer" icon="tag" [series]="1" />
        <ui-stat label="Units on hand" [value]="unitsOnHand()" format="integer" icon="box" [series]="3" />
        <ui-stat label="Stock value at cost" [value]="stockValue()" prefix="৳" icon="money" [series]="6" />
        <ui-stat label="Below reorder level" [value]="lowCount()" format="integer" icon="alert" [series]="2" [upIsGood]="false" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find stock"
        placeholder="Item name, code or category…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printPdf()"
      >
        <div class="w-44">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="sb-branch">Branch</label>
          <select id="sb-branch" class="ctl" [value]="branchId()" (change)="branchId.set($any($event.target).value)">
            <option value="">All branches</option>
            @for (branch of branches(); track branch.id) {
              <option [value]="branch.id">{{ branch.name }}</option>
            }
          </select>
        </div>
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="sb-date">As on</label>
          <input id="sb-date" type="date" class="ctl" [value]="asOnDate()" (input)="asOnDate.set($any($event.target).value)" />
        </div>
      </ui-filter-bar>

      @if (view() === 'chart') {
        <ui-card heading="Top items by stock value" subheading="At cost price" icon="chart" [padded]="false">
          <div class="p-4">
            <ui-columns [data]="valueSeries()" [height]="260" color="var(--viz-3)" ariaLabel="Stock value by item" />
          </div>
        </ui-card>
      }

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="15"
        [trackBy]="trackRow"
        emptyTitle="No stock rows"
        emptyMessage="Record opening stock or a purchase to see balances here."
      />
    </div>
  `,
})
export class StockBalancePage {
  protected readonly viewOptions = VIEW_OPTIONS;
  protected readonly columns = COLUMNS;
  protected readonly trackRow = (row: StockRow) => `${row.itemId}-${row.branchId}`;
  protected readonly branches = lookup('branches');
  private readonly items = lookup('items');
  protected readonly store = new ListStore<StockRow>((filter) => posApi.stock(filter));

  protected readonly search = signal('');
  protected readonly branchId = signal('');
  protected readonly asOnDate = signal(today());
  protected readonly view = signal<'table' | 'chart'>('table');

  /** The stock report carries quantities only; value and reorder level come from the item master. */
  private readonly priced = computed(() => withItemCosts(this.store.rows(), this.items()));
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.priced().filter((row) =>
      needle ? `${row.itemName} ${row.itemCode} ${row.categoryName}`.toLowerCase().includes(needle) : true,
    );
  });
  protected readonly itemCount = computed(() => new Set(this.filtered().map((row) => row.itemId)).size);
  protected readonly unitsOnHand = computed(() => sum(this.filtered(), (row) => row.balance));
  protected readonly stockValue = computed(() => sum(this.filtered(), (row) => row.value));
  protected readonly lowCount = computed(() => this.filtered().filter((row) => row.balance <= row.reorderQuantity).length);
  protected readonly valueSeries = computed<Point[]>(() =>
    [...this.filtered()]
      .sort((a, b) => b.value - a.value)
      .slice(0, 12)
      .map((row) => ({ label: row.itemName.slice(0, 10), value: row.value })),
  );

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.branchId();
      this.asOnDate();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    const branchId = this.branchId();
    void this.store.load({ branchId: branchId ? Number(branchId) : null, asOnDate: this.asOnDate() });
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Code: row.itemCode,
      Item: row.itemName,
      Category: row.categoryName,
      Branch: row.branchName,
      Opening: row.opening,
      Purchase: row.purchase,
      'Sales return': row.salesReturn,
      'Transfer in': row.transferIn,
      Sales: row.sales,
      'Purchase return': row.purchaseReturn,
      'Transfer out': row.transferOut,
      Balance: row.balance,
      Rate: row.rate,
      Value: row.value,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('stock-balance', this.reportRows());
  }

  protected printPdf(): void {
    print.report({
      title: 'Stock balance',
      subtitle: `As at ${prettyDate(this.asOnDate())}`,
      filename: 'stock-balance',
      landscape: true,
      filters: [
        { label: 'Branch', value: this.branches().find((row) => String(row.id) === this.branchId())?.name ?? 'All branches' },
        { label: 'Search', value: this.search() || 'All items' },
      ],
      summary: [
        { label: 'Distinct items', value: String(this.itemCount()) },
        { label: 'Units on hand', value: String(this.unitsOnHand()) },
        { label: 'Stock value at cost', value: currency(this.stockValue()) },
        { label: 'Below reorder level', value: String(this.lowCount()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { Balance: this.unitsOnHand(), Value: this.stockValue() },
          emptyMessage: 'No stock matches this selection.',
        },
      ],
    });
  }
}
