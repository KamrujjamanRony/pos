import { openFromRoute } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, clamp, currency, dateRange, downloadCsv, money, prettyDate, round2, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { PaymentMode, SalesEntry, SalesReturn } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiEmpty, UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

interface ReturnLine {
  key: string;
  itemId: number | null;
  itemName: string;
  salesPrice: number;
  quantity: number;
  maxQuantity: number;
  serialNo: string;
}

const COLUMNS: Column<SalesReturn>[] = [
  { key: 'returnNo', header: 'Return', value: (row) => row.returnNo, kind: 'mono', width: '130px' },
  { key: 'returnDate', header: 'Date', value: (row) => row.returnDate, kind: 'date', width: '120px' },
  { key: 'customerName', header: 'Customer', value: (row) => row.customerName ?? '—', kind: 'strong', sub: (row) => row.remarks },
  { key: 'lines', header: 'Lines', value: (row) => row.details.length, align: 'right', hideOnMobile: true },
  { key: 'netAmount', header: 'Return value', value: (row) => row.netAmount ?? 0, kind: 'money', align: 'right' },
  { key: 'refundAmount', header: 'Refunded', value: (row) => row.refundAmount, kind: 'money', align: 'right' },
];

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** The credit note handed back to the customer. */
function printNote(row: SalesReturn): void {
  print.document({
    title: 'Credit note — sales return',
    documentNo: row.returnNo,
    filename: `credit-note-${row.returnNo}`,
    meta: [
      { label: 'Date', value: prettyDate(row.returnDate) },
      { label: 'Against invoice', value: row.salesEntryId ? `#${row.salesEntryId}` : '—' },
      { label: 'Refund mode', value: row.paymentMode },
    ],
    parties: [{ heading: 'Returned by', lines: [row.customerName || 'Walk-in customer'] }],
    section: {
      columns: [
        { key: 'Item', align: 'left' },
        { key: 'Serial', align: 'left' },
        { key: 'Qty', align: 'right' },
        { key: 'Rate', align: 'right' },
        { key: 'Amount', align: 'right' },
      ],
      rows: row.details.map((line) => ({
        Item: line.itemName ?? '—',
        Serial: line.serialNo,
        Qty: line.quantity,
        Rate: line.salesPrice,
        Amount: line.salesPrice * line.quantity,
      })),
      totals: {
        Qty: sum(row.details, (line) => line.quantity),
        Amount: sum(row.details, (line) => line.salesPrice * line.quantity),
      },
    },
    totals: [
      { label: 'Discount', value: `− ${currency(row.discount)}` },
      { label: 'Credit value', value: currency(row.netAmount), strong: true },
      { label: `Refunded (${row.paymentMode})`, value: currency(row.refundAmount) },
    ],
    amountInWords: amountInWords(row.netAmount),
    note: row.remarks || undefined,
    signatures: ['Customer', 'Authorised signature'],
  });
}

@Component({
  selector: 'app-sales-returns',
  imports: [UiButton, UiCombobox, UiFilterBar, UiModal, UiNumberInput, UiEmpty, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="undo" title="Sales returns" subtitle="Goods coming back in, and the refund that goes with them.">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openCreate()">New return</ui-button>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-3">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a return"
        placeholder="Return number, customer, reason…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No returns recorded"
        emptyMessage="Returns raised against an invoice will appear here."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="printer" ariaLabel="Print credit note" (pressed)="printNote(row)" />
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit return ' + row.returnNo" (pressed)="openEdit(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete return" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + editing()!.returnNo : 'Record a sales return'"
        [subheading]="
          editing()
            ? 'Saving replaces every line and re-posts the stock and refund. The invoice cannot change.'
            : 'Pick the original invoice, then adjust the quantities coming back.'
        "
      >
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Return date" for="sr-date" [required]="true">
              <input id="sr-date" type="date" class="ctl" [value]="returnDate()" (input)="returnDate.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Original invoice" for="sr-invoice" [required]="true" hint="Only invoices from the last 90 days are listed.">
              <ui-combobox
                inputId="sr-invoice"
                [options]="invoices()"
                [labelOf]="invoiceLabel"
                [keyOf]="idOf"
                [subOf]="invoiceSub"
                [(value)]="salesEntryId"
                [disabled]="!!editing()"
                (selected)="loadInvoice($event)"
                placeholder="Search by invoice number or customer"
              />
            </ui-field>
          </div>

          @if (lines().length) {
            <div class="overflow-hidden rounded-xl border border-line">
              <table class="w-full text-left text-[13px]">
                <thead class="bg-surface-2">
                  <tr>
                    <th [class]="th">Item</th>
                    <th [class]="th + ' w-24 text-right'">Sold</th>
                    <th [class]="th + ' w-28 text-right'">Returning</th>
                    <th [class]="th + ' w-28 text-right'">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  @for (line of lines(); track line.key) {
                    <tr class="border-t border-line">
                      <td class="px-3 py-2">
                        <p class="font-medium text-ink">{{ line.itemName }}</p>
                        <p class="num text-[11.5px] text-faint">{{ money(line.salesPrice) }} each{{ line.serialNo ? ' · ' + line.serialNo : '' }}</p>
                      </td>
                      <td class="num px-3 py-2 text-right text-muted">{{ line.maxQuantity }}</td>
                      <td class="px-3 py-2">
                        <ui-number-input
                          [integer]="true"
                          inputClass="ctl ctl-sm text-right"
                          [value]="line.quantity"
                          [ariaLabel]="'Quantity returning for ' + line.itemName"
                          (valueChange)="setQuantity(line.key, $event)"
                        />
                      </td>
                      <td class="num px-3 py-2 text-right font-medium">{{ money(line.salesPrice * line.quantity) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <ui-field label="Refund mode" for="sr-mode">
                <select id="sr-mode" class="ctl" [value]="paymentMode()" (change)="onMode($any($event.target).value)">
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                </select>
              </ui-field>
              <ui-field label="Account" for="sr-account">
                <select
                  id="sr-account"
                  class="ctl"
                  [value]="paymentAccountId() ?? ''"
                  (change)="paymentAccountId.set(+$any($event.target).value || null)"
                >
                  @for (account of accounts(); track account.id) {
                    <option [value]="account.id">{{ account.name }}</option>
                  }
                </select>
              </ui-field>
              <ui-field label="Refund amount" for="sr-refund" [hint]="'Return value ' + currency(total())">
                <ui-number-input inputId="sr-refund" [(value)]="refundAmount" />
              </ui-field>
            </div>

            <ui-field label="Reason" for="sr-remarks">
              <input
                id="sr-remarks"
                type="text"
                class="ctl"
                [value]="remarks()"
                (input)="remarks.set($any($event.target).value)"
                placeholder="Damaged in transit, expired lot, wrong kit…"
              />
            </ui-field>
          } @else {
            <ui-empty title="Choose an invoice" message="The lines from that invoice will appear here, ready to adjust." icon="receipt" />
          }
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!total()" (pressed)="save()">{{ editing() ? 'Save changes' : 'Post return' }}</ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class SalesReturnsPage {
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly money = money;
  protected readonly currency = currency;
  protected readonly printNote = printNote;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly invoiceLabel = (row: SalesEntry) => row.invoiceNo;
  protected readonly invoiceSub = (row: SalesEntry) => `${row.customerName ?? 'Walk-in'} · ${currency(row.netAmount)}`;

  private readonly state = watch(lookupStore);
  protected readonly store = new ListStore<SalesReturn>((filter) => posApi.salesReturns.search(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    rows: this.store.rows,
    numberOf: (row) => row.returnNo,
    edit: (row) => void this.openEdit(row),
    print: (row) => this.printNote(row),
  });
  protected readonly editorOpen = signal(false);
  /** The saved return being edited, or null for a new one. */
  protected readonly editing = signal<SalesReturn | null>(null);
  protected readonly saving = signal(false);

  protected readonly returnDate = signal(today());
  protected readonly salesEntryId = signal<number | string | null>(null);
  private readonly source = signal<SalesEntry | null>(null);
  protected readonly lines = signal<ReturnLine[]>([]);
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly refundAmount = signal(0);
  protected readonly remarks = signal('');
  protected readonly invoices = signal<SalesEntry[]>([]);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? `${row.returnNo} ${row.customerName} ${row.remarks}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Returns', value: String(filtered.length) },
      { label: 'Return value', value: currency(sum(filtered, (row) => row.netAmount ?? 0)) },
      { label: 'Refunded', value: currency(sum(filtered, (row) => row.refundAmount)) },
    ];
  });

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );
  protected readonly total = computed(() => round2(this.lines().reduce((t, line) => t + line.salesPrice * line.quantity, 0)));

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.from();
      this.to();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to() });
  }

  protected async openCreate(): Promise<void> {
    this.editing.set(null);
    this.returnDate.set(today());
    this.salesEntryId.set(null);
    this.source.set(null);
    this.lines.set([]);
    this.refundAmount.set(0);
    this.remarks.set('');
    this.paymentMode.set('Cash');
    this.paymentAccountId.set(this.state().cashAccounts[0]?.id ?? null);
    this.editorOpen.set(true);
    try {
      this.invoices.set(await posApi.sales.search({ fromDate: addDays(today(), -90), toDate: today() }));
    } catch {
      /* surfaced by the transport */
    }
  }

  /**
   * Opens a saved return: its invoice is fetched again (`GET /SalesEntry/{id}`)
   * so every invoice line is offered, with this return's quantities filled in.
   * `PUT` replaces the whole grid. The API checks over-returns, leaving this return's own lines out.
   */
  protected async openEdit(row: SalesReturn): Promise<void> {
    if (row.salesEntryId == null) {
      toast.warn('Not linked to an invoice', `${row.returnNo} was recorded without an invoice. Delete it and record it again to change it.`);
      return;
    }
    let invoice: SalesEntry;
    try {
      invoice = await posApi.sales.byId(row.salesEntryId);
    } catch {
      return; /* surfaced by the transport */
    }
    this.editing.set(row);
    this.returnDate.set(row.returnDate.slice(0, 10));
    this.invoices.set([invoice]);
    this.salesEntryId.set(invoice.id);
    this.loadInvoice(invoice);
    const pending = [...(row.details ?? [])];
    this.lines.update((lines) =>
      lines.map((line) => {
        const at = pending.findIndex(
          (done) => Number(done.itemId) === Number(line.itemId) && (done.serialNo ?? '') === (line.serialNo ?? ''),
        );
        const fallback = at < 0 ? pending.findIndex((done) => Number(done.itemId) === Number(line.itemId)) : at;
        if (fallback < 0) return line;
        const [done] = pending.splice(fallback, 1);
        return { ...line, quantity: clamp(done.quantity, 0, line.maxQuantity) };
      }),
    );
    this.refundAmount.set(row.refundAmount ?? 0);
    this.remarks.set(row.remarks ?? '');
    this.paymentMode.set(row.paymentMode ?? 'Cash');
    this.paymentAccountId.set(row.paymentAccountId == null ? null : Number(row.paymentAccountId));
    this.editorOpen.set(true);
  }

  protected onMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected loadInvoice(invoice: SalesEntry): void {
    this.source.set(invoice);
    this.lines.set(
      invoice.details.map((line, index) => ({
        key: `rl-${index}`,
        itemId: line.itemId,
        itemName: line.itemName ?? '',
        salesPrice: line.salesPrice,
        quantity: 0,
        maxQuantity: line.quantity,
        serialNo: line.serialNo ?? '',
      })),
    );
    this.refundAmount.set(0);
  }

  protected setQuantity(key: string, value: number): void {
    const next = this.lines().map((line) => (line.key === key ? { ...line, quantity: clamp(value, 0, line.maxQuantity) } : line));
    this.lines.set(next);
    this.refundAmount.set(round2(next.reduce((t, line) => t + line.salesPrice * line.quantity, 0)));
  }

  protected async save(): Promise<void> {
    const details = this.lines().filter((line) => line.quantity > 0);
    const source = this.source();
    if (!source || !details.length) {
      toast.warn('Nothing to return', 'Set a quantity on at least one line.');
      return;
    }
    this.saving.set(true);
    try {
      const editing = this.editing();
      const payload = {
        returnDate: this.returnDate(),
        branchId: source.branchId,
        customerId: source.customerId,
        salesEntryId: source.id,
        details: details.map((line) => ({
          itemId: line.itemId,
          salesPrice: line.salesPrice,
          quantity: line.quantity,
          serialNo: line.serialNo,
        })),
        // A discount set elsewhere (the API supports one) is kept on edit; this screen does not set one.
        discount: editing?.discount ?? 0,
        ...(editing?.discountType ? { discountType: editing.discountType } : {}),
        refundAmount: this.refundAmount(),
        paymentMode: this.paymentMode(),
        paymentAccountId: this.paymentAccountId(),
        remarks: this.remarks(),
        postBy: currentUserName(),
      };
      const saved = editing ? await posApi.salesReturns.update(editing.id, payload) : await posApi.salesReturns.create(payload);
      this.editing.set(null);
      toast.success(editing ? 'Return updated' : 'Return posted', `${saved.returnNo} · ${currency(saved.netAmount)}`);
      this.editorOpen.set(false);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: SalesReturn): Promise<void> {
    if (!(await confirm.askDelete(`return ${row.returnNo}`))) return;
    try {
      await posApi.salesReturns.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Return deleted', `${row.returnNo} was removed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Return: row.returnNo,
      Date: row.returnDate,
      Customer: row.customerName,
      Lines: row.details.length,
      Value: row.netAmount,
      Refunded: row.refundAmount,
      Reason: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('sales-returns', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Sales returns',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'sales-returns',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Lines: sum(filtered, (row) => row.details.length),
            Value: sum(filtered, (row) => row.netAmount ?? 0),
            Refunded: sum(filtered, (row) => row.refundAmount),
          },
          emptyMessage: 'No returns in this window.',
        },
      ],
    });
  }
}
