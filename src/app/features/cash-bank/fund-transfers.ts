import { openFromRoute } from '../../shared/route-search';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, signal, untracked, type WritableSignal } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, currency, dateRange, downloadCsv, prettyDate, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { FundTransfer, PaymentMode } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

const COLUMNS: Column<FundTransfer>[] = [
  { key: 'transferNo', header: 'Transfer', value: (row) => row.transferNo, kind: 'mono', width: '130px' },
  { key: 'transferDate', header: 'Date', value: (row) => row.transferDate, kind: 'date', width: '120px' },
  {
    key: 'route',
    header: 'Route',
    value: (row) => `${row.fromAccountName} → ${row.toAccountName}`,
    kind: 'strong',
    sub: (row) => `${row.fromMode} to ${row.toMode}${row.remarks ? ` · ${row.remarks}` : ''}`,
  },
  { key: 'referenceNo', header: 'Reference', value: (row) => row.referenceNo || '—', hideOnMobile: true },
  { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
];

interface Side {
  label: string;
  prefix: string;
  mode: WritableSignal<PaymentMode>;
  account: WritableSignal<number | null>;
}

@Component({
  selector: 'app-fund-transfers',
  imports: [NgTemplateOutlet, UiButton, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="transfer" title="Fund transfers" subtitle="Moving money between your own cash and bank accounts.">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openCreate()">New transfer</ui-button>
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
        searchLabel="Find a transfer"
        placeholder="Transfer number, account, reference…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No transfers in this window"
        emptyMessage="Bank a day's takings to see it here."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <ui-button variant="ghost" size="icon" icon="printer" [ariaLabel]="'Print transfer ' + row.transferNo" (pressed)="printVoucher(row)" />
        <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit transfer ' + row.transferNo" (pressed)="openEdit(row)" />
        <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete transfer" (pressed)="remove(row)" />
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit ' + editing()!.transferNo : 'New fund transfer'"
        [subheading]="
          editing()
            ? 'Saving rewrites both cash book rows. The number stays the same.'
            : 'One account is credited and the other debited on the same date.'
        "
      >
        <div class="space-y-4">
          <ui-field label="Transfer date" for="ft-date" [required]="true">
            <input id="ft-date" type="date" class="ctl" [value]="transferDate()" (input)="transferDate.set($any($event.target).value)" />
          </ui-field>
          <div class="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
            <ng-container *ngTemplateOutlet="side; context: { $implicit: fromSide, error: '' }" />
            <div class="hidden justify-center pb-6 sm:flex">
              <span class="grid size-9 place-items-center rounded-full bg-brand-soft text-brand-text">
                <ui-icon name="arrowRight" [size]="17" />
              </span>
            </div>
            <ng-container
              *ngTemplateOutlet="side; context: { $implicit: toSide, error: sameAccount() ? 'Pick a different account.' : '' }"
            />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Amount" for="ft-amount" [required]="true">
              <ui-number-input inputId="ft-amount" [(value)]="amount" />
            </ui-field>
            <ui-field label="Reference" for="ft-ref" hint="Cheque or deposit slip number.">
              <input id="ft-ref" type="text" class="ctl" [value]="referenceNo()" (input)="referenceNo.set($any($event.target).value)" />
            </ui-field>
          </div>
          <ui-field label="Remarks" for="ft-remarks">
            <input
              id="ft-remarks"
              type="text"
              class="ctl"
              [value]="remarks()"
              (input)="remarks.set($any($event.target).value)"
              placeholder="Day-end banking…"
            />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="amount() <= 0 || sameAccount()" (pressed)="save()">
            {{ editing() ? 'Save changes' : 'Post transfer' }}
          </ui-button>
        </div>
      </ui-modal>

      <ng-template #side let-side let-error="error">
        <div class="space-y-3 rounded-xl border border-line bg-surface-2/50 p-3.5">
          <p class="text-[11.5px] font-semibold tracking-wide text-faint uppercase">{{ side.label }}</p>
          <ui-field label="Mode" [for]="side.prefix + '-mode'">
            <select [id]="side.prefix + '-mode'" class="ctl" [value]="side.mode()" (change)="onMode(side, $any($event.target).value)">
              <option value="Cash">Cash</option>
              <option value="Bank">Bank</option>
            </select>
          </ui-field>
          <ui-field label="Account" [for]="side.prefix + '-account'" [error]="error">
            <select
              [id]="side.prefix + '-account'"
              class="ctl"
              [value]="side.account() ?? ''"
              [attr.aria-invalid]="error ? true : null"
              (change)="side.account.set(+$any($event.target).value || null)"
            >
              @for (account of accountsFor(side.mode()); track account.id) {
                <option [value]="account.id">{{ account.name }}</option>
              }
            </select>
          </ui-field>
        </div>
      </ng-template>
    </div>
  `,
})
export class FundTransfersPage {
  protected readonly columns = COLUMNS;
  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<FundTransfer>((filter) => posApi.fundTransfers.search(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    rows: this.store.rows,
    numberOf: (row) => row.transferNo,
    edit: (row) => this.openEdit(row),
    print: (row) => this.printVoucher(row),
  });
  protected readonly editorOpen = signal(false);
  /** The saved transfer being edited, or null for a new one. */
  protected readonly editing = signal<FundTransfer | null>(null);
  protected readonly saving = signal(false);
  protected readonly transferDate = signal(today());
  private readonly fromMode = signal<PaymentMode>('Cash');
  private readonly toMode = signal<PaymentMode>('Bank');
  private readonly fromAccountId = signal<number | null>(null);
  private readonly toAccountId = signal<number | null>(null);
  protected readonly amount = signal(0);
  protected readonly referenceNo = signal('');
  protected readonly remarks = signal('');

  protected readonly fromSide: Side = { label: 'From', prefix: 'ft-from', mode: this.fromMode, account: this.fromAccountId };
  protected readonly toSide: Side = { label: 'To', prefix: 'ft-to', mode: this.toMode, account: this.toAccountId };

  protected readonly sameAccount = computed(
    () => this.fromMode() === this.toMode() && this.fromAccountId() === this.toAccountId(),
  );

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) =>
        needle ? `${row.transferNo} ${row.fromAccountName} ${row.toAccountName} ${row.referenceNo}`.toLowerCase().includes(needle) : true,
      );
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Transfers', value: String(filtered.length) },
      { label: 'Total moved', value: currency(sum(filtered, (row) => row.amount)) },
      {
        label: 'Banked',
        value: currency(
          sum(
            filtered.filter((row) => row.toMode === 'Bank'),
            (row) => row.amount,
          ),
        ),
      },
    ];
  });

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

  protected accountsFor(mode: PaymentMode) {
    return mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts;
  }

  protected onMode(side: Side, mode: PaymentMode): void {
    side.mode.set(mode);
    side.account.set(this.accountsFor(mode)[0]?.id ?? null);
  }

  protected openCreate(): void {
    const state = this.state();
    this.editing.set(null);
    this.transferDate.set(today());
    this.fromMode.set('Cash');
    this.toMode.set('Bank');
    this.fromAccountId.set(state.cashAccounts[0]?.id ?? null);
    this.toAccountId.set(state.bankAccounts[0]?.id ?? null);
    this.amount.set(0);
    this.referenceNo.set('');
    this.remarks.set('Day-end banking');
    this.editorOpen.set(true);
  }

  /** Opens a saved transfer in the editor; `PUT` rewrites both cash book rows. */
  protected openEdit(row: FundTransfer): void {
    this.editing.set(row);
    this.transferDate.set(row.transferDate.slice(0, 10));
    this.fromMode.set(row.fromMode);
    this.toMode.set(row.toMode);
    this.fromAccountId.set(row.fromAccountId == null ? null : Number(row.fromAccountId));
    this.toAccountId.set(row.toAccountId == null ? null : Number(row.toAccountId));
    this.amount.set(row.amount);
    this.referenceNo.set(row.referenceNo ?? '');
    this.remarks.set(row.remarks ?? '');
    this.editorOpen.set(true);
  }

  /** The contra voucher: which account the money left and which it reached. */
  protected printVoucher(row: FundTransfer): void {
    const from = `${row.fromMode}${row.fromAccountName ? ` · ${row.fromAccountName}` : ''}`;
    const to = `${row.toMode}${row.toAccountName ? ` · ${row.toAccountName}` : ''}`;
    print.document({
      title: 'Fund transfer voucher',
      documentNo: row.transferNo,
      filename: `fund-transfer-${row.transferNo}`,
      meta: [
        { label: 'Date', value: prettyDate(row.transferDate) },
        { label: 'Reference', value: row.referenceNo || '—' },
      ],
      parties: [
        { heading: 'Paid from', lines: [from, 'Money out'] },
        { heading: 'Received into', lines: [to, 'Money in'] },
      ],
      totals: [{ label: 'Amount', value: currency(row.amount), strong: true }],
      amountInWords: amountInWords(row.amount),
      note: row.remarks || undefined,
      signatures: ['Prepared by', 'Authorised signature'],
    });
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    try {
      const editing = this.editing();
      const payload = {
        transferDate: this.transferDate(),
        fromMode: this.fromMode(),
        fromAccountId: this.fromAccountId(),
        toMode: this.toMode(),
        toAccountId: this.toAccountId(),
        amount: this.amount(),
        referenceNo: this.referenceNo(),
        remarks: this.remarks(),
        postBy: currentUserName(),
      };
      const saved = editing ? await posApi.fundTransfers.update(editing.id, payload) : await posApi.fundTransfers.create(payload);
      this.editing.set(null);
      toast.success(editing ? 'Transfer updated' : 'Transfer posted', `${saved.transferNo} · ${currency(saved.amount)}`);
      this.editorOpen.set(false);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: FundTransfer): Promise<void> {
    if (!(await confirm.askDelete(`transfer ${row.transferNo}`))) return;
    try {
      await posApi.fundTransfers.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Transfer deleted', `${row.transferNo} was reversed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Transfer: row.transferNo,
      Date: row.transferDate,
      From: `${row.fromMode} · ${row.fromAccountName}`,
      To: `${row.toMode} · ${row.toAccountName}`,
      Amount: row.amount,
      Reference: row.referenceNo,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('fund-transfers', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Fund transfers',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'fund-transfers',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: { Amount: sum(this.filtered(), (row) => row.amount) },
          emptyMessage: 'No transfers in this window.',
        },
      ],
    });
  }
}
