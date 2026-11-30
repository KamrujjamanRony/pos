import { openFromRoute, urlParam } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { addDays, amountInWords, currency, dateRange, downloadCsv, money, prettyDate, round2, sum, today } from '@/lib/format';
import { LOAN_TYPES, loanType, toLoanBalanceRows } from '@/lib/loan';
import { lookupStore, lookups } from '@/lib/lookups';
import type { LoanBalanceRow, LoanParty, LoanType, LoanVoucher, PaymentMode } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

type Key = number | string | null;

/** What one voucher does to the two balances a party carries. */
function effectOf(type: LoanType, amount: number) {
  switch (type) {
    case 'Taken':
      return { payable: amount, receivable: 0 };
    case 'Repay':
      return { payable: -amount, receivable: 0 };
    case 'Given':
      return { payable: 0, receivable: amount };
    case 'Collect':
      return { payable: 0, receivable: -amount };
  }
}

/** The loan voucher handed over with the money, or kept on file. */
export function printLoanVoucher(row: LoanVoucher, partyName: string): void {
  const meta = loanType(row.loanType);
  print.document({
    title: `Loan voucher — ${meta.label.toLowerCase()}`,
    documentNo: row.voucherNo,
    filename: `loan-${row.voucherNo}`,
    meta: [
      { label: 'Date', value: prettyDate(row.voucherDate) },
      { label: 'Type', value: meta.label },
      { label: 'Mode', value: `${row.mode}${row.accountName ? ` · ${row.accountName}` : ''}` },
      { label: 'Reference', value: row.referenceNo || '—' },
    ],
    parties: [
      { heading: meta.direction === 'In' ? 'Received from' : 'Paid to', lines: [partyName] },
      { heading: 'Effect', lines: [meta.effect, meta.direction === 'In' ? 'Money in' : 'Money out'] },
    ],
    totals: [{ label: 'Amount', value: currency(row.amount), strong: true }],
    amountInWords: amountInWords(row.amount),
    note: row.remarks || undefined,
    signatures: [meta.direction === 'In' ? 'Paid by' : 'Received by', 'Authorised signature'],
  });
}

@Component({
  selector: 'app-loan-vouchers',
  imports: [RouterLink, UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiField, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="handCoins"
        title="Loan vouchers"
        subtitle="Loans taken and repaid, given and collected. Every voucher writes one cash book row."
      >
        <a [class]="outlineLink" routerLink="/loans/balance">
          <ui-icon name="pie" [size]="16" />
          Balances
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New voucher</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Taken" [value]="totalOf('Taken')" prefix="৳" icon="arrowDownRight" [series]="1" [deltaCaption]="'Repaid ' + currency(totalOf('Repay'))" />
        <ui-stat label="Given" [value]="totalOf('Given')" prefix="৳" icon="arrowUpRight" [series]="4" [deltaCaption]="'Collected ' + currency(totalOf('Collect'))" />
        <ui-stat label="Money in" [value]="moneyIn()" prefix="৳" icon="arrowDownRight" [series]="3" deltaCaption="Taken + collected" />
        <ui-stat label="Money out" [value]="moneyOut()" prefix="৳" icon="arrowUpRight" [series]="2" [upIsGood]="false" deltaCaption="Repaid + given" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a voucher"
        placeholder="Voucher number, party, reference…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="lv-type">Type</label>
          <select id="lv-type" class="ctl" [value]="typeFilter()" (change)="typeFilter.set($any($event.target).value)">
            <option value="">All types</option>
            @for (option of loanTypes; track option.value) {
              <option [value]="option.value">{{ option.label }}</option>
            }
          </select>
        </div>
        <div class="w-56">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="lv-party">Party</label>
          <ui-combobox
            inputId="lv-party"
            [options]="state().loanParties"
            [labelOf]="partyLabel"
            [keyOf]="idOf"
            [subOf]="partySub"
            [(value)]="partyFilter"
            placeholder="All parties"
          />
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        [clickable]="true"
        (rowClick)="openEditor($event)"
        [initialSort]="{ key: 'voucherDate', direction: 'desc' }"
        emptyTitle="No loan vouchers in this window"
        emptyMessage="Record a loan taken from a bank, or money lent out, to see it here."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="printer" [ariaLabel]="'Print ' + row.voucherNo" (pressed)="printVoucher(row)" />
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + row.voucherNo" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + row.voucherNo" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + editing()!.voucherNo : 'New loan voucher'"
        subheading="The voucher number is issued on save and never changes."
      >
        <div class="space-y-5">
          <fieldset>
            <legend class="mb-2 text-[12.5px] font-medium text-muted">What is happening?</legend>
            <div class="grid gap-2 sm:grid-cols-4" role="radiogroup">
              @for (option of loanTypes; track option.value) {
                @let active = option.value === type();
                <button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="active"
                  [class]="
                    'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ' +
                    (active ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2')
                  "
                  (click)="type.set(option.value)"
                >
                  <span [class]="'inline-flex items-center gap-1.5 text-[13.5px] font-semibold ' + (active ? 'text-brand-text' : 'text-ink')">
                    <ui-icon [name]="option.icon" [size]="15" />
                    {{ option.label }}
                  </span>
                  <span class="text-[11.5px] text-muted">
                    Money {{ option.direction.toLowerCase() }} · {{ option.effect.toLowerCase() }}
                  </span>
                </button>
              }
            </div>
          </fieldset>

          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Loan party" for="lv-edit-party" [required]="true">
              <div class="flex gap-2">
                <div class="min-w-0 flex-1">
                  <ui-combobox
                    inputId="lv-edit-party"
                    [options]="state().loanParties"
                    [labelOf]="partyLabel"
                    [keyOf]="idOf"
                    [subOf]="partySub"
                    [(value)]="partyId"
                    placeholder="Bank, lender or borrower"
                  />
                </div>
                <ui-button can="create" canMenu="Loan Party" variant="outline" icon="plus" ariaLabel="Add a new loan party" (pressed)="openQuick()">New</ui-button>
              </div>
            </ui-field>
            <ui-field label="Voucher date" for="lv-date" [required]="true">
              <input id="lv-date" type="date" class="ctl" [value]="voucherDate()" (input)="voucherDate.set($any($event.target).value)" />
            </ui-field>
          </div>

          @if (partyId() !== null) {
            <div class="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-3.5 text-[13px] sm:grid-cols-3">
              <div>
                <p class="text-[11.5px] text-muted">We owe {{ selectedParty()?.name ?? 'them' }}</p>
                <p class="num mt-0.5 font-semibold text-ink">
                  {{ positionLoading() ? '…' : money(projected()?.base?.payable ?? position()?.payable ?? 0) }}
                </p>
              </div>
              <div>
                <p class="text-[11.5px] text-muted">Owed to us by {{ selectedParty()?.name ?? 'them' }}</p>
                <p class="num mt-0.5 font-semibold text-ink">
                  {{ positionLoading() ? '…' : money(projected()?.base?.receivable ?? position()?.receivable ?? 0) }}
                </p>
              </div>
              <div>
                <p class="text-[11.5px] text-muted">After this voucher</p>
                <p class="num mt-0.5 font-semibold text-brand-text">
                  {{ projected() ? money(projected()!.payable) + ' / ' + money(projected()!.receivable) : '—' }}
                </p>
              </div>
            </div>
          }

          <div class="grid gap-4 sm:grid-cols-3">
            <ui-field label="Amount" for="lv-amount" [required]="true" [error]="overPayment()">
              <div class="flex gap-1.5">
                <ui-number-input inputId="lv-amount" placeholder="0.00" [invalid]="!!overPayment()" [(value)]="amount" />
                @if (projected() && (type() === 'Repay' || type() === 'Collect')) {
                  <button
                    type="button"
                    class="shrink-0 rounded-xl border border-line bg-surface px-3 text-[12px] font-semibold text-brand-text transition hover:bg-surface-2"
                    (click)="settleAll()"
                  >
                    All
                  </button>
                }
              </div>
            </ui-field>
            <ui-field [label]="typeMeta().direction === 'In' ? 'Received into' : 'Paid from'" for="lv-mode">
              <select id="lv-mode" class="ctl" [value]="mode()" (change)="onMode($any($event.target).value)">
                <option value="Bank">Bank</option>
                <option value="Cash">Cash</option>
              </select>
            </ui-field>
            <ui-field label="Account" for="lv-account" [required]="true">
              <select id="lv-account" class="ctl" [value]="accountId() ?? ''" (change)="accountId.set(+$any($event.target).value || null)">
                @if (!accounts().length) {
                  <option value="">No {{ mode().toLowerCase() }} accounts</option>
                }
                @for (account of accounts(); track account.id) {
                  <option [value]="account.id">{{ account.name }}</option>
                }
              </select>
            </ui-field>
          </div>

          @if (amount() > 0) {
            <p class="text-[12.5px] text-faint">In words: {{ amountInWords(amount()) }}</p>
          }

          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Reference" for="lv-ref" hint="Agreement, cheque or transaction number.">
              <input id="lv-ref" type="text" class="ctl" [value]="referenceNo()" (input)="referenceNo.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Remarks" for="lv-remarks">
              <input
                id="lv-remarks"
                type="text"
                class="ctl"
                [value]="remarks()"
                placeholder="Working capital, instalment 3…"
                (input)="remarks.set($any($event.target).value)"
              />
            </ui-field>
          </div>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          @if (editing(); as voucher) {
            <ui-button variant="outline" icon="printer" (pressed)="printVoucher(voucher)">Print</ui-button>
          }
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="partyId() === null || !(amount() > 0)" (pressed)="save()">
            {{ editing() ? 'Save voucher' : 'Post voucher' }}
          </ui-button>
        </div>
      </ui-modal>

      <ui-modal [(open)]="quickOpen" size="sm" heading="New loan party" subheading="More details can be added under Loan parties.">
        <form class="space-y-4" (submit)="$event.preventDefault(); quickAdd()">
          <ui-field label="Name" for="lv-quick-name" [required]="true">
            <input id="lv-quick-name" data-autofocus type="text" class="ctl" [value]="quickName()" (input)="quickName.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Contact number" for="lv-quick-contact">
            <input id="lv-quick-contact" type="tel" class="ctl" [value]="quickContact()" (input)="quickContact.set($any($event.target).value)" />
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="quickOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="quickSaving()" [disabled]="!quickName().trim()" (pressed)="quickAdd()">
            Add party
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class LoanVouchersPage {
  protected readonly loanTypes = LOAN_TYPES;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly currency = currency;
  protected readonly money = money;
  protected readonly amountInWords = amountInWords;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly partyLabel = (row: LoanParty) => row.name;
  protected readonly partySub = (row: LoanParty) => row.contactNumber;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<LoanVoucher>((filter) => posApi.loans.search(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -90));
  protected readonly to = signal(today());
  protected readonly typeFilter = signal<'' | LoanType>('');
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    extra: [urlParam('type', this.typeFilter, ['', 'Taken', 'Repay', 'Given', 'Collect'])],
    rows: this.store.rows,
    numberOf: (row) => row.voucherNo,
    edit: (row) => this.openEditor(row),
    print: (row) => this.printVoucher(row),
  });
  protected readonly partyFilter = signal<Key>(null);

  protected readonly editorOpen = signal(false);
  protected readonly editing = signal<LoanVoucher | null>(null);
  protected readonly saving = signal(false);
  protected readonly voucherDate = signal(today());
  protected readonly partyId = signal<Key>(null);
  protected readonly type = signal<LoanType>('Taken');
  protected readonly mode = signal<PaymentMode>('Bank');
  protected readonly accountId = signal<number | null>(null);
  protected readonly amount = signal(0);
  protected readonly referenceNo = signal('');
  protected readonly remarks = signal('');
  protected readonly position = signal<LoanBalanceRow | null>(null);
  protected readonly positionLoading = signal(false);

  protected readonly quickOpen = signal(false);
  protected readonly quickName = signal('');
  protected readonly quickContact = signal('');
  protected readonly quickSaving = signal(false);

  private partyName(row: Pick<LoanVoucher, 'loanPartyId' | 'loanPartyName'>): string {
    return row.loanPartyName ?? this.state().loanParties.find((party) => party.id === row.loanPartyId)?.name ?? '—';
  }

  // Server filters are applied too; repeating them here keeps the list right
  // even if the API ignores one of them.
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const typeFilter = this.typeFilter();
    const partyFilter = this.partyFilter();
    this.state();
    return this.store
      .rows()
      .filter(
        (row) =>
          (!typeFilter || row.loanType === typeFilter) &&
          (partyFilter === null || row.loanPartyId === Number(partyFilter)) &&
          (!needle || `${row.voucherNo} ${this.partyName(row)} ${row.referenceNo} ${row.remarks}`.toLowerCase().includes(needle)),
      );
  });

  private readonly totals = computed(() => {
    const filtered = this.filtered();
    const of = (value: LoanType) =>
      sum(
        filtered.filter((row) => row.loanType === value),
        (row) => row.amount,
      );
    return { Taken: of('Taken'), Repay: of('Repay'), Given: of('Given'), Collect: of('Collect') };
  });
  protected readonly moneyIn = computed(() => this.totals().Taken + this.totals().Collect);
  protected readonly moneyOut = computed(() => this.totals().Repay + this.totals().Given);

  protected readonly columns = computed<Column<LoanVoucher>[]>(() => {
    this.state();
    return [
      { key: 'voucherNo', header: 'Voucher', value: (row) => row.voucherNo, kind: 'mono', width: '130px' },
      { key: 'voucherDate', header: 'Date', value: (row) => row.voucherDate, kind: 'date', width: '120px' },
      {
        key: 'party',
        header: 'Party',
        value: (row) => this.partyName(row),
        kind: 'strong',
        sub: (row) => [row.referenceNo, row.remarks].filter(Boolean).join(' · '),
      },
      {
        key: 'loanType',
        header: 'Type',
        value: (row) => loanType(row.loanType).label,
        kind: 'badge',
        tone: (row) => loanType(row.loanType).tone,
      },
      {
        key: 'account',
        header: 'Cash / bank',
        value: (row) => [row.mode, row.accountName].filter(Boolean).join(' · '),
        hideOnMobile: true,
      },
      {
        key: 'in',
        header: 'Money in',
        value: (row) => (loanType(row.loanType).direction === 'In' ? row.amount : ''),
        kind: 'money',
        align: 'right',
      },
      {
        key: 'out',
        header: 'Money out',
        value: (row) => (loanType(row.loanType).direction === 'Out' ? row.amount : ''),
        kind: 'money',
        align: 'right',
      },
    ];
  });

  protected readonly typeMeta = computed(() => loanType(this.type()));
  protected readonly accounts = computed(() => (this.mode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts));
  protected readonly selectedParty = computed(() => this.state().loanParties.find((party) => party.id === Number(this.partyId())));

  /** Balances after saving: today's, minus the voucher being edited, plus the form. */
  protected readonly projected = computed(() => {
    const position = this.position();
    if (!position) return null;
    const editing = this.editing();
    let payable = position.payable;
    let receivable = position.receivable;
    if (editing && editing.loanPartyId === Number(this.partyId())) {
      const before = effectOf(editing.loanType, editing.amount);
      payable -= before.payable;
      receivable -= before.receivable;
    }
    const base = { payable: round2(payable), receivable: round2(receivable) };
    const after = effectOf(this.type(), this.amount());
    return { base, payable: round2(base.payable + after.payable), receivable: round2(base.receivable + after.receivable) };
  });

  protected readonly overPayment = computed(() => {
    const projected = this.projected();
    const type = this.type();
    return projected && (projected.payable < -0.005 || projected.receivable < -0.005)
      ? type === 'Repay'
        ? `Only ${currency(projected.base.payable)} is owed to this party — the repayment is more than that.`
        : type === 'Collect'
          ? `This party only owes ${currency(projected.base.receivable)} — the collection is more than that.`
          : 'Reducing this voucher would leave more repaid or collected than was ever lent.'
      : '';
  });

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.from();
      this.to();
      this.typeFilter();
      this.partyFilter();
      untracked(() => this.reload());
    });

    // The party's position before this voucher, so the editor can show what is left.
    effect((onCleanup) => {
      const open = this.editorOpen();
      const partyId = this.partyId();
      if (!open || partyId === null) {
        this.position.set(null);
        return;
      }
      let live = true;
      this.positionLoading.set(true);
      posApi
        .loanBalance({ loanPartyId: Number(partyId) })
        .then((body) => {
          if (!live) return;
          const rows = toLoanBalanceRows(body);
          this.position.set(rows.find((row) => row.loanPartyId === Number(partyId)) ?? rows[0] ?? null);
        })
        .catch(() => live && this.position.set(null))
        .finally(() => live && this.positionLoading.set(false));
      onCleanup(() => {
        live = false;
      });
    });
  }

  protected reload(): void {
    const partyFilter = this.partyFilter();
    void this.store.load({
      fromDate: this.from(),
      toDate: this.to(),
      loanType: this.typeFilter() || null,
      loanPartyId: partyFilter === null ? null : Number(partyFilter),
    });
  }

  protected totalOf(value: LoanType): number {
    return this.totals()[value];
  }

  protected printVoucher(row: LoanVoucher): void {
    printLoanVoucher(row, this.partyName(row));
  }

  protected onMode(next: PaymentMode): void {
    this.mode.set(next);
    this.accountId.set((next === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected settleAll(): void {
    const projected = this.projected();
    if (!projected) return;
    this.amount.set(Math.max(0, this.type() === 'Repay' ? projected.base.payable : projected.base.receivable));
  }

  protected openEditor(row: LoanVoucher | null): void {
    const state = this.state();
    const partyFilter = this.partyFilter();
    this.editing.set(row);
    this.voucherDate.set(row?.voucherDate?.slice(0, 10) ?? today());
    this.partyId.set(row?.loanPartyId ?? (partyFilter === null ? null : Number(partyFilter)));
    this.type.set(row?.loanType ?? 'Taken');
    const nextMode = row?.mode ?? 'Bank';
    this.mode.set(nextMode);
    this.accountId.set(row?.accountId ?? (nextMode === 'Cash' ? state.cashAccounts : state.bankAccounts)[0]?.id ?? null);
    this.amount.set(row?.amount ?? 0);
    this.referenceNo.set(row?.referenceNo ?? '');
    this.remarks.set(row?.remarks ?? '');
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    const partyId = this.partyId();
    const amount = this.amount();
    const accountId = this.accountId();
    if (partyId === null) return void toast.warn('Party required', 'Choose who the loan is with.');
    if (!(amount > 0)) return void toast.warn('Amount required', 'Enter an amount above zero.');
    if (!accountId) return void toast.warn('Account required', `Pick the ${this.mode().toLowerCase()} account the money moves through.`);
    this.saving.set(true);
    const editing = this.editing();
    const payload: Partial<LoanVoucher> = {
      voucherDate: this.voucherDate(),
      loanPartyId: Number(partyId),
      loanType: this.type(),
      mode: this.mode(),
      accountId,
      amount,
      referenceNo: this.referenceNo(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    try {
      const saved = editing ? await posApi.loans.update(editing.id, payload) : await posApi.loans.create(payload);
      toast.success(
        editing ? 'Voucher updated' : 'Voucher posted',
        `${saved?.voucherNo ?? editing?.voucherNo ?? 'Loan voucher'} · ${currency(amount)}`,
      );
      this.editorOpen.set(false);
      this.reload();
    } catch {
      // OVER_PAYMENT and friends come back with a message the toast already shows.
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: LoanVoucher): Promise<void> {
    if (!(await confirm.askDelete(`loan voucher ${row.voucherNo}`))) return;
    try {
      await posApi.loans.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Voucher deleted', `${row.voucherNo} and its cash book row were removed.`);
    } catch {
      /* surfaced by the transport — e.g. deleting a Taken voucher already repaid */
    }
  }

  protected openQuick(): void {
    this.quickName.set('');
    this.quickContact.set('');
    this.quickOpen.set(true);
  }

  protected async quickAdd(): Promise<void> {
    const name = this.quickName().trim();
    if (!name) return;
    if (this.state().loanParties.some((party) => party.name.trim().toLowerCase() === name.toLowerCase())) {
      return void toast.warn('Already on file', `${name} is already a loan party.`);
    }
    this.quickSaving.set(true);
    try {
      const created = await posApi.loanParties.create({ name, contactNumber: this.quickContact(), postBy: currentUserName() });
      await lookups.refresh('loanParties');
      const id = created?.id ?? lookups.get().loanParties.find((party) => party.name === name)?.id ?? null;
      this.partyId.set(id);
      this.quickOpen.set(false);
      toast.success('Party added', `${name} is ready for vouchers.`);
    } catch {
      /* surfaced by the transport */
    } finally {
      this.quickSaving.set(false);
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Voucher: row.voucherNo,
      Date: row.voucherDate,
      Party: this.partyName(row),
      Type: loanType(row.loanType).label,
      Mode: row.mode,
      Account: row.accountName ?? '',
      'Money in': loanType(row.loanType).direction === 'In' ? row.amount : 0,
      'Money out': loanType(row.loanType).direction === 'Out' ? row.amount : 0,
      Reference: row.referenceNo,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('loan-vouchers', this.reportRows());
  }

  protected printReport(): void {
    const typeFilter = this.typeFilter();
    print.report({
      title: 'Loan vouchers',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'loan-vouchers',
      landscape: true,
      filters: [
        { label: 'Type', value: typeFilter ? loanType(typeFilter).label : 'All types' },
        {
          label: 'Party',
          value: this.state().loanParties.find((party) => party.id === Number(this.partyFilter()))?.name ?? 'All parties',
        },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Taken', value: currency(this.totalOf('Taken')) },
        { label: 'Repaid', value: currency(this.totalOf('Repay')) },
        { label: 'Given', value: currency(this.totalOf('Given')) },
        { label: 'Collected', value: currency(this.totalOf('Collect')) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { 'Money in': this.moneyIn(), 'Money out': this.moneyOut() },
          emptyMessage: 'No loan vouchers in this window.',
        },
      ],
    });
  }
}
