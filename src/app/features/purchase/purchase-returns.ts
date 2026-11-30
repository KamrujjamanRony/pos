import { openFromRoute } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, clamp, currency, dateRange, downloadCsv, money, prettyDate, round2, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { PaymentMode, PurchaseEntry, PurchaseReturn } from '@/lib/models';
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
  purchasePrice: number;
  quantity: number;
  maxQuantity: number;
}

const COLUMNS: Column<PurchaseReturn>[] = [
  { key: 'returnNo', header: 'Return', value: (row) => row.returnNo, kind: 'mono', width: '130px' },
  { key: 'returnDate', header: 'Date', value: (row) => row.returnDate, kind: 'date', width: '120px' },
  { key: 'supplierName', header: 'Supplier', value: (row) => row.supplierName ?? '—', kind: 'strong', sub: (row) => row.remarks },
  { key: 'lines', header: 'Lines', value: (row) => row.details.length, align: 'right', hideOnMobile: true },
  { key: 'netAmount', header: 'Return value', value: (row) => row.netAmount ?? 0, kind: 'money', align: 'right' },
  { key: 'cashReceive', header: 'Cash back', value: (row) => row.cashReceive, kind: 'money', align: 'right' },
];

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** The debit note sent to the supplier. */
function printNote(row: PurchaseReturn): void {
  print.document({
    title: 'Debit note — purchase return',
    documentNo: row.returnNo,
    filename: `debit-note-${row.returnNo}`,
    meta: [
      { label: 'Date', value: prettyDate(row.returnDate) },
      { label: 'Against entry', value: row.purchaseEntryId ? `#${row.purchaseEntryId}` : '—' },
      { label: 'Recovery mode', value: row.paymentMode },
    ],
    parties: [{ heading: 'Returned to', lines: [row.supplierName || '—'] }],
    section: {
      columns: [
        { key: 'Item', align: 'left' },
        { key: 'Qty', align: 'right' },
        { key: 'Cost', align: 'right' },
        { key: 'Amount', align: 'right' },
      ],
      rows: row.details.map((line) => ({
        Item: line.itemName ?? '—',
        Qty: line.quantity,
        Cost: line.purchasePrice,
        Amount: line.purchasePrice * line.quantity,
      })),
      totals: {
        Qty: sum(row.details, (line) => line.quantity),
        Amount: sum(row.details, (line) => line.purchasePrice * line.quantity),
      },
    },
    totals: [
      { label: 'Discount', value: `− ${currency(row.discount)}` },
      { label: 'Debit value', value: currency(row.netAmount), strong: true },
      { label: `Recovered (${row.paymentMode})`, value: currency(row.cashReceive) },
    ],
    amountInWords: amountInWords(row.netAmount),
    note: row.remarks || undefined,
    signatures: ['Supplier', 'Authorised signature'],
  });
}

@Component({
  selector: 'app-purchase-returns',
  imports: [UiButton, UiCombobox, UiFilterBar, UiModal, UiNumberInput, UiEmpty, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="undo" title="Purchase returns" subtitle="Stock going back to a supplier, and the credit that comes with it.">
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
        placeholder="Return number, supplier, reason…"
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
        emptyMessage="Returns raised against a goods receipt will appear here."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="printer" ariaLabel="Print debit note" (pressed)="printNote(row)" />
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit return ' + row.returnNo" (pressed)="openEdit(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete return" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + editing()!.returnNo : 'Record a purchase return'"
        [subheading]="
          editing()
            ? 'Saving replaces every line and re-posts the stock and cash. The purchase cannot change.'
            : 'Pick the goods receipt, then set what is going back.'
        "
      >
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Return date" for="pr-date" [required]="true">
              <input id="pr-date" type="date" class="ctl" [value]="returnDate()" (input)="returnDate.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Goods receipt" for="pr-entry" [required]="true" hint="Receipts from the last 120 days are listed.">
              <ui-combobox
                inputId="pr-entry"
                [options]="entries()"
                [labelOf]="entryLabel"
                [keyOf]="idOf"
                [subOf]="entrySub"
                [(value)]="purchaseEntryId"
                [disabled]="!!editing()"
                (selected)="loadEntry($event)"
                placeholder="Search by entry number or supplier"
              />
            </ui-field>
          </div>

          @if (lines().length) {
            <div class="overflow-hidden rounded-xl border border-line">
              <table class="w-full text-left text-[13px]">
                <thead class="bg-surface-2">
                  <tr>
                    <th [class]="th">Item</th>
                    <th [class]="th + ' w-24 text-right'">Received</th>
                    <th [class]="th + ' w-28 text-right'">Returning</th>
                    <th [class]="th + ' w-28 text-right'">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  @for (line of lines(); track line.key) {
                    <tr class="border-t border-line">
                      <td class="px-3 py-2">
                        <p class="font-medium text-ink">{{ line.itemName }}</p>
                        <p class="num text-[11.5px] text-faint">{{ money(line.purchasePrice) }} each</p>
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
                      <td class="num px-3 py-2 text-right font-medium">{{ money(line.purchasePrice * line.quantity) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <ui-field label="Credit mode" for="pr-mode">
                <select id="pr-mode" class="ctl" [value]="paymentMode()" (change)="onMode($any($event.target).value)">
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                </select>
              </ui-field>
              <ui-field label="Account" for="pr-account">
                <select
                  id="pr-account"
                  class="ctl"
                  [value]="paymentAccountId() ?? ''"
                  (change)="paymentAccountId.set(+$any($event.target).value || null)"
                >
                  @for (account of accounts(); track account.id) {
                    <option [value]="account.id">{{ account.name }}</option>
                  }
                </select>
              </ui-field>
              <ui-field label="Cash received back" for="pr-cash" [hint]="'Return value ' + currency(total())">
                <ui-number-input inputId="pr-cash" [(value)]="cashReceive" />
              </ui-field>
            </div>

            <ui-field label="Reason" for="pr-remarks">
              <input
                id="pr-remarks"
                type="text"
                class="ctl"
                [value]="remarks()"
                (input)="remarks.set($any($event.target).value)"
                placeholder="Damaged units, short expiry, wrong model…"
              />
            </ui-field>
          } @else {
            <ui-empty title="Choose a goods receipt" message="The lines from that receipt will appear here, ready to adjust." icon="truck" />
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
export class PurchaseReturnsPage {
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly money = money;
  protected readonly currency = currency;
  protected readonly printNote = printNote;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly entryLabel = (row: PurchaseEntry) => row.invoiceNo;
  protected readonly entrySub = (row: PurchaseEntry) => `${row.supplierName ?? ''} · ${currency(row.netAmount)}`;

  private readonly state = watch(lookupStore);
  protected readonly store = new ListStore<PurchaseReturn>((filter) => posApi.purchaseReturns.search(filter));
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
  protected readonly editing = signal<PurchaseReturn | null>(null);
  protected readonly saving = signal(false);

  protected readonly returnDate = signal(today());
  protected readonly purchaseEntryId = signal<number | string | null>(null);
  private readonly source = signal<PurchaseEntry | null>(null);
  protected readonly lines = signal<ReturnLine[]>([]);
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly cashReceive = signal(0);
  protected readonly remarks = signal('');
  protected readonly entries = signal<PurchaseEntry[]>([]);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? `${row.returnNo} ${row.supplierName} ${row.remarks}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Returns', value: String(filtered.length) },
      { label: 'Return value', value: currency(sum(filtered, (row) => row.netAmount ?? 0)) },
      { label: 'Cash recovered', value: currency(sum(filtered, (row) => row.cashReceive)) },
    ];
  });

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );
  protected readonly total = computed(() => round2(this.lines().reduce((t, line) => t + line.purchasePrice * line.quantity, 0)));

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
    this.purchaseEntryId.set(null);
    this.source.set(null);
    this.lines.set([]);
    this.cashReceive.set(0);
    this.remarks.set('');
    this.paymentMode.set('Cash');
    this.paymentAccountId.set(this.state().cashAccounts[0]?.id ?? null);
    this.editorOpen.set(true);
    try {
      this.entries.set(await posApi.purchases.search({ fromDate: addDays(today(), -120), toDate: today() }));
    } catch {
      /* surfaced by the transport */
    }
  }

  /**
   * Opens a saved return: its purchase is fetched again (`GET /PurchaseEntry/{id}`)
   * so every line is offered, with this return's quantities filled in.
   * `PUT` replaces the whole grid.
   */
  protected async openEdit(row: PurchaseReturn): Promise<void> {
    if (row.purchaseEntryId == null) {
      toast.warn('Not linked to a purchase', `${row.returnNo} was recorded without a purchase. Delete it and record it again to change it.`);
      return;
    }
    let entry: PurchaseEntry;
    try {
      entry = await posApi.purchases.byId(row.purchaseEntryId);
    } catch {
      return; /* surfaced by the transport */
    }
    this.editing.set(row);
    this.returnDate.set(row.returnDate.slice(0, 10));
    this.entries.set([entry]);
    this.purchaseEntryId.set(entry.id);
    this.loadEntry(entry);
    const pending = [...(row.details ?? [])];
    this.lines.update((lines) =>
      lines.map((line) => {
        const at = pending.findIndex((done) => Number(done.itemId) === Number(line.itemId));
        if (at < 0) return line;
        const [done] = pending.splice(at, 1);
        return { ...line, quantity: clamp(done.quantity, 0, line.maxQuantity) };
      }),
    );
    this.cashReceive.set(row.cashReceive ?? 0);
    this.remarks.set(row.remarks ?? '');
    this.paymentMode.set(row.paymentMode ?? 'Cash');
    this.paymentAccountId.set(row.paymentAccountId == null ? null : Number(row.paymentAccountId));
    this.editorOpen.set(true);
  }

  protected onMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected loadEntry(entry: PurchaseEntry): void {
    this.source.set(entry);
    this.lines.set(
      entry.details.map((line, index) => ({
        key: `prl-${index}`,
        itemId: line.itemId,
        itemName: line.itemName ?? '',
        purchasePrice: line.purchasePrice,
        quantity: 0,
        maxQuantity: line.quantity,
      })),
    );
    this.cashReceive.set(0);
  }

  protected setQuantity(key: string, value: number): void {
    const next = this.lines().map((line) => (line.key === key ? { ...line, quantity: clamp(value, 0, line.maxQuantity) } : line));
    this.lines.set(next);
    this.cashReceive.set(round2(next.reduce((t, line) => t + line.purchasePrice * line.quantity, 0)));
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
        supplierId: source.supplierId,
        purchaseEntryId: source.id,
        details: details.map((line) => ({
          itemId: line.itemId,
          purchasePrice: line.purchasePrice,
          salesPrice: 0,
          quantity: line.quantity,
        })),
        // A discount set elsewhere is kept on edit; this screen does not set one.
        discount: editing?.discount ?? 0,
        cashReceive: this.cashReceive(),
        paymentMode: this.paymentMode(),
        paymentAccountId: this.paymentAccountId(),
        remarks: this.remarks(),
        postBy: currentUserName(),
      };
      const saved = editing ? await posApi.purchaseReturns.update(editing.id, payload) : await posApi.purchaseReturns.create(payload);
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

  protected async remove(row: PurchaseReturn): Promise<void> {
    if (!(await confirm.askDelete(`return ${row.returnNo}`))) return;
    try {
      await posApi.purchaseReturns.remove(row.id);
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
      Supplier: row.supplierName,
      Lines: row.details.length,
      Value: row.netAmount,
      'Cash back': row.cashReceive,
      Reason: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('purchase-returns', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Purchase returns',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'purchase-returns',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Lines: sum(filtered, (row) => row.details.length),
            Value: sum(filtered, (row) => row.netAmount ?? 0),
            'Cash back': sum(filtered, (row) => row.cashReceive),
          },
          emptyMessage: 'No returns in this window.',
        },
      ],
    });
  }
}
