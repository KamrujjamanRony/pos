import { openFromRoute, urlParam } from '../../shared/route-search';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { DEPOSIT_TYPES, depositType, expenseClassifier, textKey } from '@/lib/expenses';
import { addDays, amountInWords, currency, dateRange, downloadCsv, money, prettyDate, round2, sum, today } from '@/lib/format';
import { lookupStore, lookups, nameById } from '@/lib/lookups';
import type { DepositWithdraw, DepositWithdrawType, ExpenseName, PaymentMode } from '@/lib/models';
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

/** What one voucher does to its account: deposits add, withdrawals take away. */
const signed = (type: DepositWithdrawType, amount: number) => (type === 'Deposit' ? amount : -amount);

const asType = (value: string | null): '' | DepositWithdrawType => (value === 'Deposit' || value === 'Withdrawal' ? value : '');

/** The voucher handed over with the money, or filed with the bill it paid. */
export function printDepositVoucher(row: DepositWithdraw, accountName: string, headName = ''): void {
  const meta = depositType(row.voucherType);
  print.document({
    title: `${meta.label} voucher`,
    documentNo: row.voucherNo,
    filename: `${meta.value.toLowerCase()}-${row.voucherNo}`,
    meta: [
      { label: 'Date', value: prettyDate(row.voucherDate) },
      { label: 'Type', value: meta.label },
      { label: 'Mode', value: `${row.mode}${accountName ? ` · ${accountName}` : ''}` },
      { label: 'Reference', value: row.referenceNo || '—' },
    ],
    parties: [
      { heading: 'Particulars', lines: [row.particulars || '—', headName ? `Expense head: ${headName}` : null] },
      {
        heading: meta.direction === 'In' ? 'Received into' : 'Paid from',
        lines: [accountName || row.mode, meta.direction === 'In' ? 'Money in' : 'Money out'],
      },
    ],
    totals: [{ label: 'Amount', value: currency(row.amount), strong: true }],
    amountInWords: amountInWords(row.amount),
    note: row.remarks || undefined,
    signatures: [meta.direction === 'In' ? 'Deposited by' : 'Received by', 'Authorised signature'],
  });
}

/**
 * Money in and out of one cash or bank account with no party on the other
 * side — capital brought in, bills and drawings paid out. Withdrawals can be
 * filed against a registered expense, which the expense report groups by head.
 */
@Component({
  selector: 'app-deposit-withdrawals',
  imports: [RouterLink, UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiField, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="wallet"
        title="Deposits & withdrawals"
        subtitle="Capital brought in and expenses paid out of your cash and bank accounts. Every voucher writes one cash book row."
      >
        <a [class]="outlineLink" routerLink="/expenses/report">
          <ui-icon name="pie" [size]="16" />
          Expense report
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New voucher</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Deposits" [value]="deposits()" prefix="৳" icon="arrowDownRight" [series]="3" deltaCaption="Money brought in" />
        <ui-stat
          label="Withdrawals"
          [value]="withdrawals()"
          prefix="৳"
          icon="arrowUpRight"
          [series]="2"
          [upIsGood]="false"
          [deltaCaption]="'Filed to an expense ' + currency(filed())"
        />
        <ui-stat label="Net movement" [value]="deposits() - withdrawals()" prefix="৳" icon="transfer" [series]="1" deltaCaption="Deposits less withdrawals" />
        <ui-stat label="Vouchers" [value]="filtered().length" format="integer" icon="file" [series]="4" [deltaCaption]="dateRange(from(), to())" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a voucher"
        placeholder="Voucher number, particulars, expense head…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="dw-type">Type</label>
          <select id="dw-type" class="ctl" [value]="typeFilter()" (change)="typeFilter.set(asType($any($event.target).value))">
            <option value="">All types</option>
            @for (option of depositTypes; track option.value) {
              <option [value]="option.value">{{ option.label }}s</option>
            }
          </select>
        </div>
        <div class="w-36">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="dw-mode">Mode</label>
          <select id="dw-mode" class="ctl" [value]="modeFilter()" (change)="modeFilter.set($any($event.target).value)">
            <option value="">Cash &amp; bank</option>
            <option value="Cash">Cash only</option>
            <option value="Bank">Bank only</option>
          </select>
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        [trackBy]="trackRow"
        [clickable]="true"
        (rowClick)="openEditor($event)"
        [initialSort]="{ key: 'voucherDate', direction: 'desc' }"
        emptyTitle="No deposits or withdrawals in this window"
        emptyMessage="Record capital brought into the business, or a bill paid out of cash or bank, to see it here."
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
        [heading]="editing() ? 'Edit ' + editing()!.voucherNo : 'New ' + typeMeta().label.toLowerCase()"
        subheading="The voucher number is issued on save and never changes."
      >
        <form class="space-y-5" (submit)="save($event)">
          <fieldset>
            <legend class="mb-2 text-[12.5px] font-medium text-muted">What is happening?</legend>
            <div class="grid gap-2 sm:grid-cols-2" role="radiogroup">
              @for (option of depositTypes; track option.value) {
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
                    Money {{ option.direction.toLowerCase() }} · {{ option.hint.toLowerCase() }}
                  </span>
                </button>
              }
            </div>
          </fieldset>

          <div class="grid gap-4 sm:grid-cols-3">
            <ui-field label="Voucher date" for="dw-date" [required]="true">
              <input id="dw-date" type="date" class="ctl" [value]="voucherDate()" (input)="voucherDate.set($any($event.target).value)" />
            </ui-field>
            <ui-field [label]="direction() === 'In' ? 'Received into' : 'Paid from'" for="dw-edit-mode">
              <select id="dw-edit-mode" class="ctl" [value]="mode()" (change)="onMode($any($event.target).value)">
                <option value="Cash">Cash</option>
                <option value="Bank">Bank</option>
              </select>
            </ui-field>
            <ui-field label="Account" for="dw-account" [required]="true">
              <select id="dw-account" class="ctl" [value]="accountId() ?? ''" (change)="accountId.set(+$any($event.target).value || null)">
                @if (!accounts().length) {
                  <option value="">No {{ mode().toLowerCase() }} accounts</option>
                }
                @for (account of accounts(); track account.id) {
                  <option [value]="account.id">{{ account.name }}</option>
                }
              </select>
            </ui-field>
          </div>

          @if (accountId() !== null) {
            <div class="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-3.5 text-[13px] sm:grid-cols-3">
              <div>
                <p class="text-[11.5px] text-muted">In {{ accountName() || 'the account' }} now</p>
                <p class="num mt-0.5 font-semibold text-ink">
                  {{ balanceLoading() ? '…' : projected() ? money(projected()!.base) : '—' }}
                </p>
              </div>
              <div>
                <p class="text-[11.5px] text-muted">This voucher</p>
                <p
                  [class]="
                    'num mt-0.5 font-semibold ' + (amount() > 0 ? (direction() === 'In' ? 'text-pos' : 'text-neg') : 'text-faint')
                  "
                >
                  {{ amount() > 0 ? (direction() === 'In' ? '+' : '−') + money(amount()) : '—' }}
                </p>
              </div>
              <div>
                <p class="text-[11.5px] text-muted">After this voucher</p>
                <p [class]="'num mt-0.5 font-semibold ' + (projected() && projected()!.after < 0 ? 'text-neg' : 'text-brand-text')">
                  {{ balanceLoading() ? '…' : projected() ? money(projected()!.after) : '—' }}
                </p>
              </div>
            </div>
          }

          @if (type() === 'Withdrawal') {
            <ui-field
              label="Expense"
              for="dw-expense"
              [hint]="
                matched()?.expense
                  ? 'Filed under ' + matched()!.headName + ' on the expense report.'
                  : 'Pick a registered expense to file this withdrawal under its head, or type the particulars below.'
              "
            >
              <div class="flex gap-2">
                <div class="min-w-0 flex-1">
                  <ui-combobox
                    inputId="dw-expense"
                    [options]="state().expenseNames"
                    [labelOf]="nameOf"
                    [keyOf]="idOf"
                    [subOf]="expenseHead"
                    [value]="matched()?.expense?.id ?? null"
                    (selected)="particulars.set($event.name)"
                    (valueChange)="onExpenseCleared($event)"
                    [placeholder]="state().expenseNames.length ? 'Electricity bill, rent, fuel…' : 'No expenses registered yet'"
                  />
                </div>
                <ui-button can="create" canMenu="Expense Name" variant="outline" icon="plus" ariaLabel="Register a new expense" (pressed)="openQuick()">New</ui-button>
              </div>
            </ui-field>
          }

          <ui-field label="Particulars" for="dw-particulars" [required]="true" [error]="particularsError()">
            <input
              id="dw-particulars"
              type="text"
              class="ctl"
              [value]="particulars()"
              [attr.aria-invalid]="particularsError() ? true : null"
              [placeholder]="type() === 'Deposit' ? 'Owner capital introduced…' : 'Office rent, electricity bill…'"
              (input)="particulars.set($any($event.target).value)"
              (blur)="touched.set(true)"
            />
          </ui-field>

          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Amount" for="dw-amount" [required]="true" [error]="overdrawn()">
              <ui-number-input inputId="dw-amount" placeholder="0.00" [invalid]="!!overdrawn()" [(value)]="amount" />
            </ui-field>
            <ui-field label="Reference" for="dw-ref" hint="Cheque, bill or transaction number.">
              <input id="dw-ref" type="text" class="ctl" [value]="referenceNo()" (input)="referenceNo.set($any($event.target).value)" />
            </ui-field>
          </div>

          @if (amount() > 0) {
            <p class="text-[12.5px] text-faint">In words: {{ amountInWords(amount()) }}</p>
          }

          <ui-field label="Remarks" for="dw-remarks">
            <input
              id="dw-remarks"
              type="text"
              class="ctl"
              [value]="remarks()"
              [placeholder]="type() === 'Deposit' ? 'Second instalment…' : 'September bill…'"
              (input)="remarks.set($any($event.target).value)"
            />
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          @if (editing(); as voucher) {
            <ui-button variant="outline" icon="printer" (pressed)="printVoucher(voucher)">Print</ui-button>
          }
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!(amount() > 0) || !accountId()" (pressed)="save()">
            {{ editing() ? 'Save voucher' : 'Post ' + typeMeta().label.toLowerCase() }}
          </ui-button>
        </div>
      </ui-modal>

      <ui-modal [(open)]="quickOpen" size="sm" heading="Register an expense" subheading="It joins Expense names and is picked for this withdrawal.">
        <form class="space-y-4" (submit)="quickAdd($event)">
          <ui-field
            label="Expense head"
            for="dw-quick-head"
            [required]="true"
            [hint]="state().expenseHeads.length ? '' : 'No heads yet — create one under Expense heads first.'"
          >
            <ui-combobox
              inputId="dw-quick-head"
              [options]="state().expenseHeads"
              [labelOf]="nameOf"
              [keyOf]="idOf"
              [(value)]="quickHeadId"
              placeholder="Utilities, rent, salaries…"
            />
          </ui-field>
          <ui-field label="Expense name" for="dw-quick-name" [required]="true">
            <input
              id="dw-quick-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="quickName()"
              placeholder="e.g. Electricity Bill"
              (input)="quickName.set($any($event.target).value)"
            />
          </ui-field>
          @if (!state().expenseHeads.length) {
            <a class="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-brand-text hover:underline" routerLink="/expenses/heads">
              <ui-icon name="layers" [size]="14" />
              Open Expense heads
            </a>
          }
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="quickOpen.set(false)">Cancel</ui-button>
          <ui-button
            variant="primary"
            icon="save"
            [loading]="quickSaving()"
            [disabled]="!quickName().trim() || quickHeadId() === null"
            (pressed)="quickAdd()"
          >
            Add expense
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class DepositWithdrawalsPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly depositTypes = DEPOSIT_TYPES;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly currency = currency;
  protected readonly money = money;
  protected readonly dateRange = dateRange;
  protected readonly amountInWords = amountInWords;
  protected readonly asType = asType;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: { name: string }) => row.name;
  protected readonly trackRow = (row: DepositWithdraw) => row.id;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<DepositWithdraw>((filter) => posApi.depositWithdrawals.search(filter));

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  protected readonly typeFilter = signal<'' | DepositWithdrawType>(asType(this.route.snapshot.queryParamMap.get('type')));
  protected readonly modeFilter = signal<'' | PaymentMode>('');
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    extra: [urlParam('type', this.typeFilter, ['', 'Deposit', 'Withdrawal']), urlParam('mode', this.modeFilter, ['', 'Cash', 'Bank'])],
    rows: this.store.rows,
    numberOf: (row) => row.voucherNo,
    edit: (row) => this.openEditor(row),
    print: (row) => this.printVoucher(row),
  });

  protected readonly editorOpen = signal(false);
  protected readonly editing = signal<DepositWithdraw | null>(null);
  protected readonly saving = signal(false);
  protected readonly touched = signal(false);
  protected readonly voucherDate = signal(today());
  protected readonly type = signal<DepositWithdrawType>('Withdrawal');
  protected readonly mode = signal<PaymentMode>('Cash');
  protected readonly accountId = signal<number | null>(null);
  protected readonly amount = signal(0);
  protected readonly particulars = signal('');
  protected readonly referenceNo = signal('');
  protected readonly remarks = signal('');
  private readonly balance = signal<number | null>(null);
  protected readonly balanceLoading = signal(false);

  protected readonly quickOpen = signal(false);
  protected readonly quickHeadId = signal<Key>(null);
  protected readonly quickName = signal('');
  protected readonly quickSaving = signal(false);

  private presetHandled = false;

  private readonly classify = computed(() => expenseClassifier(this.state().expenseNames, this.state().expenseHeads));

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const typeFilter = this.typeFilter();
    const modeFilter = this.modeFilter();
    // Server filters are applied too; repeating them here keeps the list right
    // even if the API ignores one of them.
    return this.store
      .rows()
      .filter(
        (row) =>
          (!typeFilter || row.voucherType === typeFilter) &&
          (!modeFilter || row.mode === modeFilter) &&
          (!needle ||
            `${row.voucherNo} ${row.particulars} ${this.headOf(row)} ${this.accountNameOf(row)} ${row.referenceNo} ${row.remarks}`
              .toLowerCase()
              .includes(needle)),
      );
  });

  protected readonly deposits = computed(() =>
    sum(
      this.filtered().filter((row) => row.voucherType === 'Deposit'),
      (row) => row.amount,
    ),
  );
  protected readonly withdrawals = computed(() =>
    sum(
      this.filtered().filter((row) => row.voucherType === 'Withdrawal'),
      (row) => row.amount,
    ),
  );
  protected readonly filed = computed(() =>
    sum(
      this.filtered().filter((row) => this.headOf(row)),
      (row) => row.amount,
    ),
  );

  protected readonly columns = computed<Column<DepositWithdraw>[]>(() => {
    this.classify();
    this.state();
    return [
      { key: 'voucherNo', header: 'Voucher', value: (row) => row.voucherNo, kind: 'mono', width: '130px' },
      { key: 'voucherDate', header: 'Date', value: (row) => row.voucherDate, kind: 'date', width: '120px' },
      {
        key: 'particulars',
        header: 'Particulars',
        value: (row) => row.particulars || '—',
        kind: 'strong',
        sub: (row) => [this.headOf(row), row.referenceNo, row.remarks].filter(Boolean).join(' · '),
      },
      {
        key: 'voucherType',
        header: 'Type',
        value: (row) => depositType(row.voucherType).label,
        kind: 'badge',
        tone: (row) => depositType(row.voucherType).tone,
      },
      {
        key: 'account',
        header: 'Cash / bank',
        value: (row) => [row.mode, this.accountNameOf(row)].filter(Boolean).join(' · '),
        hideOnMobile: true,
      },
      { key: 'in', header: 'Money in', value: (row) => (row.voucherType === 'Deposit' ? row.amount : ''), kind: 'money', align: 'right' },
      { key: 'out', header: 'Money out', value: (row) => (row.voucherType === 'Withdrawal' ? row.amount : ''), kind: 'money', align: 'right' },
    ];
  });

  protected readonly typeMeta = computed(() => depositType(this.type()));
  protected readonly direction = computed(() => this.typeMeta().direction);
  protected readonly accounts = computed(() => this.accountsFor(this.mode()));
  protected readonly accountName = computed(() => this.accounts().find((account) => account.id === this.accountId())?.name ?? '');

  /** Balance before and after saving: today's, minus the voucher being edited, plus the form. */
  protected readonly projected = computed(() => {
    const balance = this.balance();
    if (balance === null) return null;
    const editing = this.editing();
    let base = balance;
    if (editing && editing.mode === this.mode() && editing.accountId === this.accountId()) {
      base -= signed(editing.voucherType, editing.amount);
    }
    base = round2(base);
    return { base, after: round2(base + signed(this.type(), this.amount())) };
  });

  protected readonly overdrawn = computed(() => {
    const projected = this.projected();
    return this.type() === 'Withdrawal' && projected && this.amount() > 0 && projected.after < -0.005
      ? `Only ${currency(projected.base)} is in ${this.accountName() || 'this account'} — this withdrawal would overdraw it.`
      : '';
  });
  protected readonly particularsError = computed(() =>
    this.touched() && !this.particulars().trim() ? 'Say what the money is for.' : '',
  );
  protected readonly matched = computed(() => (this.type() === 'Withdrawal' ? this.classify()(this.particulars()) : null));

  constructor() {
    void lookups.ensure();

    effect(() => {
      this.from();
      this.to();
      this.typeFilter();
      this.modeFilter();
      untracked(() => this.reload());
    });

    // `?new=Withdrawal` (from the expense screens) opens the editor once the account lists are in.
    effect(() => {
      const ready = this.state().ready;
      untracked(() => {
        const preset = asType(this.route.snapshot.queryParamMap.get('new'));
        if (this.presetHandled || !preset || !ready) return;
        this.presetHandled = true;
        this.openEditor(null, preset);
        // Drop the flag without a navigation, so a reload does not open the editor again.
        window.history.replaceState(null, '', window.location.pathname);
      });
    });

    // The account's balance today, so the editor can show what is left after the voucher.
    effect((onCleanup) => {
      const open = this.editorOpen();
      const mode = this.mode();
      const accountId = this.accountId();
      if (!open || !accountId) {
        this.balance.set(null);
        return;
      }
      let live = true;
      this.balanceLoading.set(true);
      posApi
        .cashBalance({ mode, accountId })
        .then((rows) => {
          if (!live) return;
          const row =
            rows.find((candidate) => candidate.mode === mode && candidate.accountId === accountId) ??
            (rows.length === 1 ? rows[0] : undefined);
          this.balance.set(row ? row.balance : null);
        })
        .catch(() => live && this.balance.set(null))
        .finally(() => live && this.balanceLoading.set(false));
      onCleanup(() => {
        live = false;
      });
    });
  }

  protected reload(): void {
    void this.store.load({
      fromDate: this.from(),
      toDate: this.to(),
      voucherType: this.typeFilter() || null,
      mode: this.modeFilter() || null,
    });
  }

  private accountsFor(value: PaymentMode) {
    return value === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts;
  }

  private accountNameOf(row: Pick<DepositWithdraw, 'mode' | 'accountId' | 'accountName'>): string {
    return row.accountName || this.accountsFor(row.mode).find((account) => account.id === row.accountId)?.name || '';
  }

  /** The expense head a withdrawal is filed under, or "" when its particulars match none. */
  private headOf(row: Pick<DepositWithdraw, 'voucherType' | 'particulars'>): string {
    if (row.voucherType !== 'Withdrawal') return '';
    const match = this.classify()(row.particulars);
    return match.expense ? match.headName : '';
  }

  protected readonly expenseHead = (expense: ExpenseName) =>
    expense.expenseHeadName || nameById(this.state().expenseHeads, expense.expenseHeadId);

  protected printVoucher(row: DepositWithdraw): void {
    printDepositVoucher(row, this.accountNameOf(row), this.headOf(row));
  }

  /** The preferred mode, unless it has no accounts and the other one does. */
  private usableMode(preferred: PaymentMode): PaymentMode {
    const other: PaymentMode = preferred === 'Cash' ? 'Bank' : 'Cash';
    return !this.accountsFor(preferred).length && this.accountsFor(other).length ? other : preferred;
  }

  protected onMode(next: PaymentMode): void {
    this.mode.set(next);
    this.accountId.set(this.accountsFor(next)[0]?.id ?? null);
  }

  protected onExpenseCleared(value: number | string | null): void {
    if (value === null && this.matched()?.expense) this.particulars.set('');
  }

  protected openEditor(row: DepositWithdraw | null, preset: DepositWithdrawType = this.typeFilter() || 'Withdrawal'): void {
    this.editing.set(row);
    this.touched.set(false);
    this.voucherDate.set(row?.voucherDate?.slice(0, 10) ?? today());
    const nextType = row?.voucherType ?? preset;
    this.type.set(nextType);
    // Bills are mostly paid in cash; capital mostly arrives in the bank.
    const nextMode = row?.mode ?? this.usableMode(this.modeFilter() || (nextType === 'Deposit' ? 'Bank' : 'Cash'));
    this.mode.set(nextMode);
    this.accountId.set(row?.accountId ?? this.accountsFor(nextMode)[0]?.id ?? null);
    this.amount.set(row?.amount ?? 0);
    this.particulars.set(row?.particulars ?? '');
    this.referenceNo.set(row?.referenceNo ?? '');
    this.remarks.set(row?.remarks ?? '');
    this.editorOpen.set(true);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    const amount = this.amount();
    const accountId = this.accountId();
    if (!(amount > 0)) return void toast.warn('Amount required', 'Enter an amount above zero.');
    if (!accountId) return void toast.warn('Account required', `Pick the ${this.mode().toLowerCase()} account the money moves through.`);
    if (!this.particulars().trim()) return;
    this.saving.set(true);
    const editing = this.editing();
    const payload: Partial<DepositWithdraw> = {
      voucherDate: this.voucherDate(),
      voucherType: this.type(),
      mode: this.mode(),
      accountId,
      amount,
      particulars: this.particulars().trim(),
      referenceNo: this.referenceNo().trim(),
      remarks: this.remarks().trim(),
      postBy: currentUserName(),
    };
    try {
      const saved = editing
        ? await posApi.depositWithdrawals.update(editing.id, payload)
        : await posApi.depositWithdrawals.create(payload);
      toast.success(
        editing ? 'Voucher updated' : `${depositType(this.type()).label} posted`,
        `${saved?.voucherNo || editing?.voucherNo || 'Voucher'} · ${currency(amount)}`,
      );
      this.editorOpen.set(false);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: DepositWithdraw): Promise<void> {
    if (!(await confirm.askDelete(`${depositType(row.voucherType).label.toLowerCase()} ${row.voucherNo}`))) return;
    try {
      await posApi.depositWithdrawals.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Voucher deleted', `${row.voucherNo} and its cash book row were removed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  protected openQuick(): void {
    const matched = this.matched();
    const heads = this.state().expenseHeads;
    this.quickHeadId.set(matched?.expenseHeadId ?? (heads.length === 1 ? heads[0].id : null));
    this.quickName.set(matched?.expense ? '' : this.particulars().trim());
    this.quickOpen.set(true);
  }

  protected async quickAdd(event?: Event): Promise<void> {
    event?.preventDefault();
    const name = this.quickName().trim().replace(/\s+/g, ' ');
    const quickHeadId = this.quickHeadId();
    if (!name || quickHeadId === null) return;
    const headId = Number(quickHeadId);
    const state = this.state();
    const existing = state.expenseNames.find(
      (expense) => expense.expenseHeadId === headId && textKey(expense.name) === textKey(name),
    );
    if (existing) {
      this.particulars.set(existing.name);
      this.quickOpen.set(false);
      return void toast.info('Already on file', `${existing.name} was already registered, so it was picked.`);
    }
    this.quickSaving.set(true);
    try {
      await posApi.expenseNames.create({ expenseHeadId: headId, name, remarks: '', postBy: currentUserName() });
      await lookups.refresh('expenseNames');
      this.particulars.set(name);
      this.quickOpen.set(false);
      toast.success('Expense added', `${name} is filed under ${nameById(state.expenseHeads, headId)}.`);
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
      Type: depositType(row.voucherType).label,
      Mode: row.mode,
      Account: this.accountNameOf(row),
      Particulars: row.particulars,
      'Expense head': this.headOf(row),
      'Money in': row.voucherType === 'Deposit' ? row.amount : 0,
      'Money out': row.voucherType === 'Withdrawal' ? row.amount : 0,
      Reference: row.referenceNo,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('deposits-withdrawals', this.reportRows());
  }

  protected printReport(): void {
    const typeFilter = this.typeFilter();
    print.report({
      title: 'Deposits & withdrawals',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'deposits-withdrawals',
      landscape: true,
      filters: [
        { label: 'Type', value: typeFilter ? depositType(typeFilter).label : 'All types' },
        { label: 'Mode', value: this.modeFilter() || 'Cash & bank' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Deposits', value: currency(this.deposits()) },
        { label: 'Withdrawals', value: currency(this.withdrawals()) },
        { label: 'Net movement', value: currency(this.deposits() - this.withdrawals()) },
        { label: 'Vouchers', value: String(this.filtered().length) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { 'Money in': this.deposits(), 'Money out': this.withdrawals() },
          emptyMessage: 'No deposits or withdrawals in this window.',
        },
      ],
    });
  }
}
