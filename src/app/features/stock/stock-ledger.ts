import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, dateRange, downloadCsv, sum, today } from '@/lib/format';
import { lookup, lookups } from '@/lib/lookups';
import type { Item, StockLedgerRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { ListStore } from '@/lib/use-list';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiPageHeader, UiTile, type Tone } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

const TONE_BY_TYPE: Record<string, Tone> = {
  Opening: 'neutral',
  Purchase: 'pos',
  'Purchase return': 'neg',
  Sale: 'info',
  'Sales return': 'warn',
  'Transfer in': 'brand',
  'Transfer out': 'brand',
};

const COLUMNS: Column<StockLedgerRow>[] = [
  { key: 'date', header: 'Date', value: (row) => row.date, kind: 'date', width: '120px' },
  { key: 'documentNo', header: 'Document', value: (row) => row.documentNo, kind: 'mono', width: '130px' },
  {
    key: 'documentType',
    header: 'Type',
    value: (row) => row.documentType,
    kind: 'badge',
    tone: (row) => TONE_BY_TYPE[row.documentType] ?? 'neutral',
  },
  {
    key: 'itemName',
    header: 'Item',
    value: (row) => row.itemName,
    kind: 'strong',
    sub: (row) => `${row.branchName}${row.remarks ? ` · ${row.remarks}` : ''}`,
  },
  { key: 'inQty', header: 'In', value: (row) => row.inQty || '', kind: 'number', align: 'right' },
  { key: 'outQty', header: 'Out', value: (row) => row.outQty || '', kind: 'number', align: 'right' },
  { key: 'balance', header: 'Running', value: (row) => row.balance, kind: 'number', align: 'right', hideOnMobile: true },
];

@Component({
  selector: 'app-stock-ledger',
  imports: [UiCombobox, UiFilterBar, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="list" title="Stock ledger" subtitle="Every movement that touched an item, in document order." />

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a movement"
        placeholder="Item or document number…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-60">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="sl-item">Item</label>
          <ui-combobox
            inputId="sl-item"
            [options]="items()"
            [labelOf]="itemLabel"
            [keyOf]="idOf"
            [subOf]="itemSub"
            [(value)]="itemId"
            placeholder="All items"
          />
        </div>
      </ui-filter-bar>

      <div class="grid gap-3 sm:grid-cols-3">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="20"
        emptyTitle="No movements in this window"
        emptyMessage="Pick a wider date range, or a different item."
      />
    </div>
  `,
})
export class StockLedgerPage {
  protected readonly columns = COLUMNS;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly itemLabel = (row: Item) => row.name;
  protected readonly itemSub = (row: Item) => row.code;
  protected readonly items = lookup('items');
  protected readonly store = new ListStore<StockLedgerRow>((filter) => posApi.stockLedger(filter));

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -30));
  protected readonly to = signal(today());
  protected readonly itemId = signal<number | string | null>(null);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) => (needle ? `${row.itemName} ${row.documentNo}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => [
    { label: 'Movements', value: String(this.filtered().length) },
    { label: 'Units in', value: String(sum(this.filtered(), (row) => row.inQty)) },
    { label: 'Units out', value: String(sum(this.filtered(), (row) => row.outQty)) },
  ]);

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.from();
      this.to();
      this.itemId();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    const itemId = this.itemId();
    void this.store.load({ fromDate: this.from(), toDate: this.to(), itemId: itemId === null ? null : Number(itemId) });
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Date: row.date,
      Document: row.documentNo,
      Type: row.documentType,
      Item: row.itemName,
      Branch: row.branchName,
      In: row.inQty,
      Out: row.outQty,
      Balance: row.balance,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('stock-ledger', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Stock ledger',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'stock-ledger',
      landscape: true,
      filters: [
        { label: 'Item', value: this.items().find((row) => row.id === Number(this.itemId()))?.name ?? 'All items' },
        { label: 'Search', value: this.search() || 'All movements' },
      ],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: { In: sum(filtered, (row) => row.inQty), Out: sum(filtered, (row) => row.outQty) },
          emptyMessage: 'No movements in this window.',
        },
      ],
    });
  }
}
