import { openFromRoute, urlParam } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { UiCan } from '../../shared/directives/can';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, currency, dateRange, downloadCsv, money, prettyDate, sum, today } from '@/lib/format';
import type { PurchaseEntry } from '@/lib/models';
import { posApi, purchasesWithSettlements } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

type Status = 'all' | 'due' | 'settled';
const STATUS_LABEL: Record<Status, string> = { all: 'All entries', due: 'Unpaid balance', settled: 'Fully paid' };

const COLUMNS: Column<PurchaseEntry>[] = [
  { key: 'invoiceNo', header: 'Entry', value: (row) => row.invoiceNo, kind: 'mono', width: '130px' },
  { key: 'receiptDate', header: 'Date', value: (row) => row.receiptDate, kind: 'date', width: '120px' },
  {
    key: 'supplierName',
    header: 'Supplier',
    value: (row) => row.supplierName ?? '—',
    kind: 'strong',
    sub: (row) => `${row.details.length} ${row.details.length === 1 ? 'line' : 'lines'} · ${row.receiptNo ?? ''}`,
  },
  { key: 'netAmount', header: 'Net', value: (row) => row.netAmount ?? 0, kind: 'money', align: 'right' },
  { key: 'cashPayment', header: 'Paid', value: (row) => row.cashPayment, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'dueAmount', header: 'Payable', value: (row) => row.dueAmount ?? 0, kind: 'money', align: 'right' },
];

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** The editor takes the entry id as a query parameter, as the static Next.js export did. */
const EDIT_PATH = '/purchase/entries/edit';

/** The goods receipt itself, on a letterhead. */
function printEntry(entry: PurchaseEntry): void {
  print.document({
    title: 'Purchase entry',
    documentNo: entry.invoiceNo,
    status: (entry.dueAmount ?? 0) > 0.5 ? 'Payable' : 'Settled',
    filename: `purchase-${entry.invoiceNo}`,
    meta: [
      { label: 'Received', value: prettyDate(entry.receiptDate) },
      { label: 'Branch', value: entry.branchName ?? '—' },
      { label: 'Supplier reference', value: entry.receiptNo || '—' },
      { label: 'Payment', value: entry.paymentMode },
    ],
    parties: [
      { heading: 'Supplier', lines: [entry.supplierName || '—'] },
      { heading: 'Received at', lines: [entry.branchName, entry.remarks] },
    ],
    section: {
      columns: [
        { key: 'Item', align: 'left' },
        { key: 'Qty', align: 'right' },
        { key: 'Cost', align: 'right' },
        { key: 'Sales price', align: 'right' },
        { key: 'Amount', align: 'right' },
      ],
      rows: entry.details.map((line) => ({
        Item: line.itemName ?? '—',
        Qty: line.quantity,
        Cost: line.purchasePrice,
        'Sales price': line.salesPrice,
        Amount: line.purchasePrice * line.quantity,
      })),
      totals: { Qty: sum(entry.details, (line) => line.quantity), Amount: entry.grossAmount ?? 0 },
    },
    totals: [
      { label: 'Gross', value: currency(entry.grossAmount) },
      { label: 'Discount', value: `− ${currency(entry.discount)}` },
      { label: 'Net', value: currency(entry.netAmount), strong: true },
      { label: `Paid (${entry.paymentMode})`, value: currency(entry.cashPayment) },
      { label: 'Payable', value: currency(entry.dueAmount) },
    ],
    amountInWords: amountInWords(entry.netAmount),
    note: entry.remarks || undefined,
    signatures: ['Store keeper', 'Authorised signature'],
  });
}

@Component({
  selector: 'app-purchase-list',
  imports: [RouterLink, UiCan, UiButton, UiFilterBar, UiIcon, UiModal, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="truck" title="Purchase entries" subtitle="Goods received from suppliers, and what has been paid against them.">
        <a *uiCan="'create'" [class]="primaryLink" routerLink="/purchase/entries/new">
          <ui-icon name="plus" [size]="16" />
          New purchase
        </a>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-4">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a purchase"
        placeholder="Invoice number, supplier, receipt…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="pl-status">Settlement</label>
          <select id="pl-status" class="ctl" [value]="status()" (change)="status.set($any($event.target).value)">
            <option value="all">All entries</option>
            <option value="due">Unpaid balance</option>
            <option value="settled">Fully paid</option>
          </select>
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [clickable]="true"
        (rowClick)="selected.set($event)"
        emptyTitle="No purchases in this window"
        emptyMessage="Widen the date range, or record a new goods receipt."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="eye" ariaLabel="View purchase" (pressed)="selected.set(row)" />
          <ui-button variant="ghost" size="icon" icon="printer" ariaLabel="Print purchase entry" (pressed)="printEntry(row)" />
          <a *uiCan="'edit'" [class]="iconLink" [routerLink]="editPath" [queryParams]="{ id: row.id }" aria-label="Edit purchase">
            <ui-icon name="edit" [size]="16" />
          </a>
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete purchase" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [open]="!!selected()"
        (dismissed)="selected.set(null)"
        variant="drawer"
        size="md"
        [heading]="selected()?.invoiceNo ?? 'Purchase'"
        [subheading]="selected()?.supplierName ?? ''"
      >
        @if (selected(); as entry) {
          <div class="space-y-5">
            <dl class="grid grid-cols-2 gap-3 text-[13px]">
              @for (field of detailFields(entry); track field.label) {
                <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
                  <dt class="text-[11.5px] text-muted">{{ field.label }}</dt>
                  <dd class="mt-0.5 font-medium text-ink">{{ field.value }}</dd>
                </div>
              }
            </dl>

            <div class="overflow-hidden rounded-xl border border-line">
              <table class="w-full text-left text-[13px]">
                <thead class="bg-surface-2">
                  <tr>
                    <th [class]="th">Item</th>
                    <th [class]="th + ' text-right'">Qty</th>
                    <th [class]="th + ' text-right'">Cost</th>
                    <th [class]="th + ' text-right'">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  @for (line of entry.details; track $index) {
                    <tr class="border-t border-line">
                      <td class="px-3 py-2 font-medium text-ink">{{ line.itemName }}</td>
                      <td class="num px-3 py-2 text-right">{{ line.quantity }}</td>
                      <td class="num px-3 py-2 text-right">{{ money(line.purchasePrice) }}</td>
                      <td class="num px-3 py-2 text-right font-medium">{{ money(line.purchasePrice * line.quantity) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <dl class="space-y-1.5 rounded-xl bg-surface-2/60 p-3.5 text-[13px]">
              <div class="flex justify-between">
                <dt class="text-muted">Gross</dt>
                <dd class="num font-medium">{{ money(entry.grossAmount) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Discount</dt>
                <dd class="num font-medium text-neg">− {{ money(entry.discount) }}</dd>
              </div>
              <div class="flex justify-between border-t border-line pt-2">
                <dt class="font-semibold text-ink">Net</dt>
                <dd class="num font-semibold text-ink">{{ currency(entry.netAmount) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Paid ({{ entry.paymentMode }})</dt>
                <dd class="num font-medium text-pos">{{ money(entry.cashPayment) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Payable</dt>
                <dd [class]="'num font-semibold ' + ((entry.dueAmount ?? 0) > 0.5 ? 'text-warn' : 'text-pos')">
                  {{ money(entry.dueAmount) }}
                </dd>
              </div>
            </dl>
          </div>
        }
        @if (selected(); as entry) {
          <div modal-footer class="contents">
            <ui-button variant="ghost" (pressed)="selected.set(null)">Close</ui-button>
            <ui-button variant="outline" icon="printer" (pressed)="printEntry(entry)">Print / PDF</ui-button>
            <a *uiCan="'edit'" [class]="primaryLink" [routerLink]="editPath" [queryParams]="{ id: entry.id }">
              <ui-icon name="edit" [size]="16" />
              Edit entry
            </a>
          </div>
        }
      </ui-modal>
    </div>
  `,
})
export class PurchaseListPage {
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly editPath = EDIT_PATH;
  protected readonly primaryLink = buttonClass('primary', 'md');
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly money = money;
  protected readonly currency = currency;
  protected readonly printEntry = printEntry;

  protected readonly store = new ListStore<PurchaseEntry>((filter) => purchasesWithSettlements(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  protected readonly status = signal<Status>('all');
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    extra: [urlParam('status', this.status, ['all', 'due', 'settled'])],
    rows: this.store.rows,
    numberOf: (row) => row.invoiceNo,
    view: (row) => this.selected.set(row),
    print: (row) => this.printEntry(row),
  });
  protected readonly selected = signal<PurchaseEntry | null>(null);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const status = this.status();
    return this.store.rows().filter((row) => {
      const hit = !needle || `${row.invoiceNo} ${row.receiptNo} ${row.supplierName} ${row.remarks}`.toLowerCase().includes(needle);
      const due = (row.dueAmount ?? 0) > 0.5;
      return hit && (status === 'all' || (status === 'due' ? due : !due));
    });
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Entries', value: String(filtered.length) },
      { label: 'Purchase value', value: currency(sum(filtered, (row) => row.netAmount ?? 0)) },
      { label: 'Paid', value: currency(sum(filtered, (row) => row.cashPayment)) },
      { label: 'Payable', value: currency(sum(filtered, (row) => row.dueAmount ?? 0)) },
    ];
  });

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

  protected detailFields(entry: PurchaseEntry) {
    return [
      { label: 'Received', value: prettyDate(entry.receiptDate) },
      { label: 'Supplier reference', value: entry.receiptNo || '—' },
      { label: 'Branch', value: entry.branchName ?? '—' },
      { label: 'Remarks', value: entry.remarks || '—' },
    ];
  }

  protected async remove(row: PurchaseEntry): Promise<void> {
    if (!(await confirm.askDelete(`purchase ${row.invoiceNo}`))) return;
    try {
      await posApi.purchases.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Purchase deleted', `${row.invoiceNo} was removed and stock was reversed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Entry: row.invoiceNo,
      Date: row.receiptDate,
      Supplier: row.supplierName,
      Reference: row.receiptNo,
      Lines: row.details.length,
      Net: row.netAmount,
      Paid: row.cashPayment,
      Payable: row.dueAmount,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('purchase-entries', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Purchase entries',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'purchase-entries',
      filters: [
        { label: 'Settlement', value: STATUS_LABEL[this.status()] },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Lines: sum(filtered, (row) => row.details.length),
            Net: sum(filtered, (row) => row.netAmount ?? 0),
            Paid: sum(filtered, (row) => row.cashPayment),
            Payable: sum(filtered, (row) => row.dueAmount ?? 0),
          },
          emptyMessage: 'No purchases in this window.',
        },
      ],
    });
  }
}
