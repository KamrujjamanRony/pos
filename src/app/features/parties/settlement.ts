import { openFromRoute } from '../../shared/route-search';
import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, currency, dateRange, downloadCsv, money, prettyDate, round2, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Id, OutstandingInvoice, PaymentMode, PaymentVoucher, Receipt } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon, type IconName } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiEmpty, UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

interface Allocation extends OutstandingInvoice {
  applied: number;
}

/** A receipt or a payment voucher, seen through the fields they share. */
interface Voucher {
  id: Id;
  number: string;
  date: string;
  partyId: Id | null;
  partyName: string;
  paymentAccountId: Id | null;
  amount: number;
  paymentMode: PaymentMode;
  referenceNo: string;
  remarks: string;
  details: { documentId: Id | null; documentNo?: string; documentDate?: string; netAmount?: number; amount: number }[];
}

interface Party {
  id: number;
  name: string;
  sub: string;
}

type Kind = 'receipt' | 'payment';

/** Everything that differs between money in from customers and money out to suppliers. */
const KINDS = {
  receipt: {
    icon: 'wallet' as IconName,
    title: 'Receipts',
    singular: 'receipt',
    subtitle: 'Money in from customers, allocated against their open invoices.',
    searchPlaceholder: 'Receipt number, customer, reference…',
    emptyMessage: 'Collect against an outstanding invoice to see it here.',
    editorHeading: 'Record a receipt',
    editorSubheading: 'Allocate against open invoices, or leave it on account as an advance.',
    party: 'Customer',
    partyPlaceholder: 'Who is paying?',
    amountLabel: 'Amount received',
    document: 'Invoice',
    documents: 'invoices',
    openHeading: 'Open invoices',
    dueLabel: 'Due',
    tileTotal: 'Collected',
    tileBank: 'Into bank',
    defaultMode: 'Cash' as PaymentMode,
    overMessage: 'The allocated total is more than the amount received.',
    editSubheading: 'Saving rewrites its cash book entry and its allocations. The customer cannot change: delete and record it again instead.',
  },
  payment: {
    icon: 'card' as IconName,
    title: 'Payments',
    singular: 'payment',
    subtitle: 'Money out to suppliers, allocated against their open purchases.',
    searchPlaceholder: 'Payment number, supplier, reference…',
    emptyMessage: 'Settle a supplier invoice to see it here.',
    editorHeading: 'Record a payment',
    editorSubheading: 'Allocate against open purchases, or leave it on account as an advance.',
    party: 'Supplier',
    partyPlaceholder: 'Who is being paid?',
    amountLabel: 'Amount paid',
    document: 'Entry',
    documents: 'purchases',
    openHeading: 'Open purchases',
    dueLabel: 'Payable',
    tileTotal: 'Paid out',
    tileBank: 'From bank',
    defaultMode: 'Bank' as PaymentMode,
    overMessage: 'The allocated total is more than the amount paid.',
    editSubheading: 'Saving rewrites its cash book entry and its allocations. The supplier cannot change: delete and record it again instead.',
  },
};

function fromReceipt(row: Receipt): Voucher {
  return {
    id: row.id,
    number: row.receiptNo,
    date: row.receiptDate,
    partyId: row.customerId,
    partyName: row.customerName ?? '—',
    paymentAccountId: row.paymentAccountId,
    amount: row.amount,
    paymentMode: row.paymentMode,
    referenceNo: row.referenceNo,
    remarks: row.remarks,
    details: (row.details ?? []).map((line) => ({
      documentId: line.salesEntryId,
      documentNo: line.invoiceNo,
      documentDate: line.invoiceDate,
      netAmount: line.invoiceNetTotal,
      amount: line.amount,
    })),
  };
}

function fromPayment(row: PaymentVoucher): Voucher {
  return {
    id: row.id,
    number: row.paymentNo,
    date: row.paymentDate,
    partyId: row.supplierId,
    partyName: row.supplierName ?? '—',
    paymentAccountId: row.paymentAccountId,
    amount: row.amount,
    paymentMode: row.paymentMode,
    referenceNo: row.referenceNo,
    remarks: row.remarks,
    details: (row.details ?? []).map((line) => ({
      documentId: line.purchaseEntryId,
      documentNo: line.invoiceNo,
      documentDate: line.invoiceDate,
      netAmount: line.invoiceNetTotal,
      amount: line.amount,
    })),
  };
}

/**
 * The allocation grid for editing a saved voucher. `Outstanding` counts this
 * voucher's own allocations as already paid (and drops invoices it settled in
 * full), while the API leaves them out of the check on `PUT`. So each of its
 * lines is added back to what that invoice can take.
 */
export function editableAllocations(
  open: readonly OutstandingInvoice[],
  own: readonly { documentId: Id | null; documentNo?: string; documentDate?: string; netAmount?: number; amount: number }[],
): (OutstandingInvoice & { applied: number })[] {
  const rows = open.map((row) => ({ ...row, applied: 0 }));
  for (const line of own) {
    if (line.documentId == null || !(line.amount > 0)) continue;
    const match = rows.find((row) => Number(row.documentId) === Number(line.documentId));
    if (match) {
      match.dueAmount = round2(match.dueAmount + line.amount);
      match.paidAmount = round2(match.paidAmount - line.amount);
      match.applied = round2(match.applied + line.amount);
    } else {
      rows.push({
        documentId: line.documentId,
        documentNo: line.documentNo ?? '',
        documentDate: line.documentDate ?? '',
        netAmount: line.netAmount ?? line.amount,
        paidAmount: round2((line.netAmount ?? line.amount) - line.amount),
        dueAmount: line.amount,
        applied: line.amount,
      });
    }
  }
  return rows.sort((a, b) => a.documentDate.localeCompare(b.documentDate));
}

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

@Component({
  selector: 'app-settlement',
  imports: [UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiEmpty, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header [icon]="copy().icon" [title]="copy().title" [subtitle]="copy().subtitle">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openCreate()">New {{ copy().singular }}</ui-button>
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
        [searchLabel]="'Find a ' + copy().singular"
        [placeholder]="copy().searchPlaceholder"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        [emptyTitle]="'No ' + copy().singular + 's in this window'"
        [emptyMessage]="copy().emptyMessage"
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="printer" [ariaLabel]="'Print ' + copy().singular + ' voucher'" (pressed)="printVoucher(row)" />
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + copy().singular + ' ' + row.number" (pressed)="openEdit(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + copy().singular" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + editing()!.number : copy().editorHeading"
        [subheading]="editing() ? copy().editSubheading : copy().editorSubheading"
      >
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field [label]="(isReceipt() ? 'Receipt' : 'Payment') + ' date'" [for]="prefix() + '-date'" [required]="true">
              <input [id]="prefix() + '-date'" type="date" class="ctl" [value]="date()" (input)="date.set($any($event.target).value)" />
            </ui-field>
            <ui-field [label]="copy().party" [for]="prefix() + '-party'" [required]="true">
              <ui-combobox
                [inputId]="prefix() + '-party'"
                [options]="parties()"
                [labelOf]="partyLabel"
                [keyOf]="partyId"
                [subOf]="partySub"
                [value]="party()"
                [disabled]="!!editing()"
                (valueChange)="onParty($event)"
                (selected)="loadOutstanding($event)"
                [placeholder]="copy().partyPlaceholder"
              />
            </ui-field>
          </div>

          <div class="grid gap-4 sm:grid-cols-3">
            <ui-field [label]="copy().amountLabel" [for]="prefix() + '-amount'" [required]="true">
              <ui-number-input [inputId]="prefix() + '-amount'" [(value)]="amount" />
            </ui-field>
            <ui-field label="Mode" [for]="prefix() + '-mode'">
              <select [id]="prefix() + '-mode'" class="ctl" [value]="paymentMode()" (change)="onMode($any($event.target).value)">
                <option value="Cash">Cash</option>
                <option value="Bank">Bank</option>
              </select>
            </ui-field>
            <ui-field label="Account" [for]="prefix() + '-account'">
              <select
                [id]="prefix() + '-account'"
                class="ctl"
                [value]="paymentAccountId() ?? ''"
                (change)="paymentAccountId.set(+$any($event.target).value || null)"
              >
                @for (account of accounts(); track account.id) {
                  <option [value]="account.id">{{ account.name }}</option>
                }
              </select>
            </ui-field>
          </div>

          @if (party() !== null) {
            <div class="overflow-hidden rounded-xl border border-line">
              <div class="flex items-center justify-between border-b border-line bg-surface-2/60 px-3.5 py-2.5">
                <h3 class="text-[13px] font-semibold text-ink">{{ copy().openHeading }}</h3>
                <ui-button variant="soft" size="sm" icon="zap" [disabled]="!allocations().length || amount() <= 0" (pressed)="autoAllocate()">
                  Auto-allocate
                </ui-button>
              </div>

              @if (allocations().length) {
                <table class="w-full text-left text-[13px]">
                  <thead class="bg-surface-2/40">
                    <tr>
                      <th [class]="th">{{ copy().document }}</th>
                      <th [class]="th">Date</th>
                      <th [class]="th + ' text-right'">{{ copy().dueLabel }}</th>
                      <th [class]="th + ' w-32 text-right'">Applying</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of allocations(); track row.documentId) {
                      <tr class="border-t border-line">
                        <td class="px-3 py-2 font-mono text-[12.5px] text-brand-text">{{ row.documentNo }}</td>
                        <td class="px-3 py-2 text-muted">{{ prettyDate(row.documentDate) }}</td>
                        <td class="num px-3 py-2 text-right">{{ money(row.dueAmount) }}</td>
                        <td class="px-3 py-2">
                          <ui-number-input
                            inputClass="ctl ctl-sm text-right"
                            [value]="row.applied"
                            [ariaLabel]="'Amount applied to ' + row.documentNo"
                            (valueChange)="setApplied(row.documentId, $event)"
                          />
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                <div class="flex flex-wrap items-center justify-between gap-3 border-t border-line px-3.5 py-2.5 text-[13px]">
                  <p class="text-muted">
                    Allocated <span class="num ml-1 font-semibold text-ink">{{ money(allocated()) }}</span>
                  </p>
                  <p [class]="unallocated() > 0.5 ? 'text-warn' : 'text-muted'">
                    On account <span class="num ml-1 font-semibold">{{ money(unallocated()) }}</span>
                  </p>
                </div>
              } @else {
                <ui-empty
                  [title]="'No open ' + copy().documents"
                  [message]="'This ' + copy().party.toLowerCase() + ' is settled — the ' + copy().singular + ' will sit on account as an advance.'"
                  icon="checkCircle"
                />
              }
            </div>
          }

          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Reference" [for]="prefix() + '-ref'" hint="Cheque or transaction number.">
              <input [id]="prefix() + '-ref'" type="text" class="ctl" [value]="referenceNo()" (input)="referenceNo.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Remarks" [for]="prefix() + '-remarks'">
              <input [id]="prefix() + '-remarks'" type="text" class="ctl" [value]="remarks()" (input)="remarks.set($any($event.target).value)" />
            </ui-field>
          </div>

          @if (overAllocated()) {
            <p class="flex items-center gap-2 rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] text-neg" role="alert">
              <ui-icon name="alert" [size]="16" />
              {{ copy().overMessage }}
            </p>
          }
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!party() || amount() <= 0 || overAllocated()" (pressed)="save()">
            {{ editing() ? 'Save changes' : 'Post ' + copy().singular }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class SettlementPage {
  readonly kind = input.required<Kind>();

  protected readonly th = TH;
  protected readonly money = money;
  protected readonly prettyDate = prettyDate;
  protected readonly partyId = (row: Party) => row.id;
  protected readonly partyLabel = (row: Party) => row.name;
  protected readonly partySub = (row: Party) => row.sub;

  protected readonly copy = computed(() => KINDS[this.kind()]);
  protected readonly isReceipt = computed(() => this.kind() === 'receipt');
  protected readonly prefix = computed(() => (this.isReceipt() ? 'rc' : 'py'));
  private readonly state = watch(lookupStore);
  protected readonly store = new ListStore<Voucher>(async (filter) =>
    this.kind() === 'receipt'
      ? (await posApi.receipts.search(filter)).map(fromReceipt)
      : (await posApi.payments.search(filter)).map(fromPayment),
  );
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    rows: this.store.rows,
    numberOf: (row) => row.number,
    edit: (row) => this.openEdit(row),
    print: (row) => this.printVoucher(row),
  });
  protected readonly editorOpen = signal(false);
  /** The saved voucher being edited, or null when recording a new one. */
  protected readonly editing = signal<Voucher | null>(null);
  protected readonly saving = signal(false);

  protected readonly date = signal(today());
  protected readonly party = signal<number | string | null>(null);
  protected readonly amount = signal(0);
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly referenceNo = signal('');
  protected readonly remarks = signal('');
  protected readonly allocations = signal<Allocation[]>([]);

  protected readonly parties = computed<Party[]>(() =>
    this.isReceipt()
      ? this.state().customers.map((row) => ({ id: row.id, name: row.customerName, sub: row.contactNumber }))
      : this.state().suppliers.map((row) => ({ id: row.id, name: row.supplierName, sub: row.mobileNumber })),
  );

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) => (needle ? `${row.number} ${row.partyName} ${row.referenceNo} ${row.remarks}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    const copy = this.copy();
    return [
      { label: copy.title, value: String(filtered.length) },
      { label: copy.tileTotal, value: currency(sum(filtered, (row) => row.amount)) },
      {
        label: copy.tileBank,
        value: currency(
          sum(
            filtered.filter((row) => row.paymentMode === 'Bank'),
            (row) => row.amount,
          ),
        ),
      },
    ];
  });

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );
  protected readonly allocated = computed(() => round2(this.allocations().reduce((total, row) => total + row.applied, 0)));
  protected readonly unallocated = computed(() => round2(this.amount() - this.allocated()));
  protected readonly overAllocated = computed(() => this.allocated() - this.amount() > 0.5);

  protected readonly columns = computed<Column<Voucher>[]>(() => {
    const isReceipt = this.isReceipt();
    return [
      { key: 'number', header: isReceipt ? 'Receipt' : 'Payment', value: (row) => row.number, kind: 'mono', width: '130px' },
      { key: 'date', header: 'Date', value: (row) => row.date, kind: 'date', width: '120px' },
      { key: 'partyName', header: this.copy().party, value: (row) => row.partyName, kind: 'strong', sub: (row) => row.remarks },
      {
        key: 'paymentMode',
        header: 'Mode',
        value: (row) => row.paymentMode,
        kind: 'badge',
        tone: (row) => (row.paymentMode === 'Cash' ? 'pos' : 'info'),
        hideOnMobile: true,
      },
      {
        key: 'allocations',
        header: isReceipt ? 'Invoices' : 'Entries',
        value: (row) => row.details.length,
        align: 'right',
        hideOnMobile: true,
      },
      { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
    ];
  });

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.kind();
      this.from();
      this.to();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to() });
  }

  protected openCreate(): void {
    const mode = this.copy().defaultMode;
    const state = this.state();
    this.editing.set(null);
    this.date.set(today());
    this.party.set(null);
    this.amount.set(0);
    this.referenceNo.set('');
    this.remarks.set('');
    this.allocations.set([]);
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? state.cashAccounts : state.bankAccounts)[0]?.id ?? null);
    this.editorOpen.set(true);
  }

  /** Opens a saved voucher in the editor, with its own allocations already applied. */
  protected openEdit(row: Voucher): void {
    this.editing.set(row);
    this.date.set(row.date.slice(0, 10));
    this.party.set(row.partyId);
    this.amount.set(row.amount);
    this.referenceNo.set(row.referenceNo ?? '');
    this.remarks.set(row.remarks ?? '');
    this.paymentMode.set(row.paymentMode);
    this.paymentAccountId.set(row.paymentAccountId == null ? null : Number(row.paymentAccountId));
    this.allocations.set(editableAllocations([], row.details));
    this.editorOpen.set(true);
    if (row.partyId != null) void this.loadOutstanding({ id: Number(row.partyId), name: row.partyName, sub: '' });
  }

  protected onParty(value: number | string | null): void {
    this.party.set(value);
    if (value === null) this.allocations.set([]);
  }

  protected onMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected async loadOutstanding(selected: Party): Promise<void> {
    const editing = this.editing();
    const own = editing && Number(editing.partyId) === Number(selected.id) ? editing.details : [];
    if (!editing) this.allocations.set([]);
    try {
      const open = this.isReceipt() ? await posApi.outstandingSales(selected.id) : await posApi.outstandingPurchases(selected.id);
      // The editor may have closed or moved to another voucher while this loaded.
      if (this.editing() !== editing) return;
      this.allocations.set(editableAllocations(open ?? [], own));
    } catch {
      /* surfaced by the transport */
    }
  }

  protected setApplied(documentId: number, value: number): void {
    const applied = Math.max(0, value);
    this.allocations.update((rows) =>
      rows.map((row) => (row.documentId === documentId ? { ...row, applied: Math.min(applied, row.dueAmount) } : row)),
    );
  }

  /** Spreads the amount across the oldest documents first. */
  protected autoAllocate(): void {
    let remaining = this.amount();
    this.allocations.update((rows) =>
      rows.map((row) => {
        const applied = round2(Math.min(remaining, row.dueAmount));
        remaining = round2(remaining - applied);
        return { ...row, applied };
      }),
    );
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const applied = this.allocations().filter((row) => row.applied > 0);
    const shared = {
      amount: this.amount(),
      paymentMode: this.paymentMode(),
      paymentAccountId: this.paymentAccountId(),
      referenceNo: this.referenceNo(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    try {
      const editing = this.editing();
      if (this.isReceipt()) {
        const payload = {
          ...shared,
          receiptDate: this.date(),
          customerId: Number(this.party()),
          details: applied.map((row) => ({ salesEntryId: row.documentId, amount: row.applied })),
        };
        const saved = editing ? await posApi.receipts.update(editing.id, payload) : await posApi.receipts.create(payload);
        toast.success(editing ? 'Receipt updated' : 'Receipt posted', `${saved.receiptNo} · ${currency(saved.amount)}`);
      } else {
        const payload = {
          ...shared,
          paymentDate: this.date(),
          supplierId: Number(this.party()),
          details: applied.map((row) => ({ purchaseEntryId: row.documentId, amount: row.applied })),
        };
        const saved = editing ? await posApi.payments.update(editing.id, payload) : await posApi.payments.create(payload);
        toast.success(editing ? 'Payment updated' : 'Payment posted', `${saved.paymentNo} · ${currency(saved.amount)}`);
      }
      this.editing.set(null);
      this.editorOpen.set(false);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: Voucher): Promise<void> {
    if (!(await confirm.askDelete(`${this.copy().singular} ${row.number}`))) return;
    try {
      await (this.isReceipt() ? posApi.receipts : posApi.payments).remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success(`${this.isReceipt() ? 'Receipt' : 'Payment'} deleted`, `${row.number} was reversed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    const isReceipt = this.isReceipt();
    const party = this.copy().party;
    return this.filtered().map((row) => ({
      [isReceipt ? 'Receipt' : 'Payment']: row.number,
      Date: row.date,
      [party]: row.partyName,
      Mode: row.paymentMode,
      Amount: row.amount,
      Reference: row.referenceNo,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv(`${this.copy().singular}s`, this.reportRows());
  }

  protected printReport(): void {
    const copy = this.copy();
    print.report({
      title: copy.title,
      subtitle: dateRange(this.from(), this.to()),
      filename: `${copy.singular}s`,
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: { Amount: sum(this.filtered(), (row) => row.amount) },
          emptyMessage: `No ${copy.singular}s in this window.`,
        },
      ],
    });
  }

  protected printVoucher(row: Voucher): void {
    const copy = this.copy();
    const isReceipt = this.isReceipt();
    print.document({
      title: isReceipt ? 'Money receipt' : 'Payment voucher',
      documentNo: row.number,
      filename: `${copy.singular}-${row.number}`,
      meta: [
        { label: 'Date', value: prettyDate(row.date) },
        { label: 'Mode', value: row.paymentMode },
        { label: 'Reference', value: row.referenceNo || '—' },
      ],
      parties: [{ heading: isReceipt ? 'Received from' : 'Paid to', lines: [row.partyName] }],
      section: {
        heading: 'Allocated against',
        columns: [
          { key: copy.document, align: 'left' },
          { key: 'Amount', align: 'right' },
        ],
        rows: row.details.map((line) => ({ [copy.document]: line.documentNo ?? 'On account', Amount: line.amount })),
        totals: { Amount: sum(row.details, (line) => line.amount) },
        emptyMessage: `Held on account — not allocated to an ${copy.document.toLowerCase()}.`,
      },
      totals: [{ label: isReceipt ? 'Received' : 'Paid', value: currency(row.amount), strong: true }],
      amountInWords: amountInWords(row.amount),
      note: row.remarks || undefined,
      signatures: isReceipt ? ['Paid by', 'Received by'] : ['Received by', 'Authorised signature'],
    });
  }
}
