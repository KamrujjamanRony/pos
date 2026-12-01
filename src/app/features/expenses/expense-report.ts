import { Component, computed, effect, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UNCLASSIFIED, expenseClassifier, textKey } from '@/lib/expenses';
import { addDays, currency, dateRange, downloadCsv, percent, round2, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { DepositWithdraw } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { watch } from '@/lib/store';
import { ListStore } from '@/lib/use-list';
import { buttonClass } from '@/ui/button';
import { UiDonut, UiMeter, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiSegmented, type SegmentOption } from '@/ui/overlays';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

type View = 'expense' | 'voucher';

const VIEW_OPTIONS: readonly SegmentOption<View>[] = [
  { value: 'expense', label: 'By expense', icon: 'pie' },
  { value: 'voucher', label: 'Vouchers', icon: 'list' },
];

/** One expense's spending in the period; unregistered particulars get a line of their own. */
interface ExpenseLine {
  key: string;
  headName: string;
  expenseName: string;
  registered: boolean;
  count: number;
  amount: number;
  share: number;
  lastPaid: string;
}

/** A withdrawal with the expense it was filed against. */
interface ExpenseVoucher extends DepositWithdraw {
  headName: string;
  expenseName: string;
  registered: boolean;
}

const EXPENSE_COLUMNS: Column<ExpenseLine>[] = [
  {
    key: 'expenseName',
    header: 'Expense',
    value: (row) => row.expenseName,
    kind: 'strong',
    sub: (row) => (row.registered ? '' : 'Not a registered expense'),
  },
  { key: 'headName', header: 'Head', value: (row) => row.headName, kind: 'badge', tone: (row) => (row.registered ? 'brand' : 'warn') },
  { key: 'count', header: 'Vouchers', value: (row) => row.count, kind: 'number', align: 'right', hideOnMobile: true },
  { key: 'lastPaid', header: 'Last paid', value: (row) => row.lastPaid, kind: 'date', align: 'right', hideOnMobile: true },
  { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
  { key: 'share', header: 'Share', value: (row) => row.share, display: (row) => percent(row.share), align: 'right', hideOnMobile: true },
];

/**
 * Where the money went: every withdrawal in the period, filed under the
 * expense its particulars name and grouped by expense head.
 */
@Component({
  selector: 'app-expense-report',
  imports: [RouterLink, UiDonut, UiMeter, UiFilterBar, UiIcon, UiSegmented, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="pie" title="Expense report" subtitle="Every withdrawal in the period, filed under its expense and grouped by head.">
        <ui-segmented [options]="viewOptions" [(value)]="view" ariaLabel="Report view" />
        <a [class]="outlineLink" routerLink="/expenses/names">
          <ui-icon name="tag" [size]="16" />
          Expense names
        </a>
        <a [class]="primaryLink" routerLink="/cash/deposits" [queryParams]="{ new: 'Withdrawal' }">
          <ui-icon name="plus" [size]="16" />
          Record expense
        </a>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat
          label="Total spent"
          [value]="total()"
          prefix="৳"
          icon="arrowUpRight"
          [series]="2"
          [upIsGood]="false"
          [deltaCaption]="dateRange(from(), to())"
        />
        <ui-stat label="Largest head" [value]="biggest()?.amount ?? 0" prefix="৳" icon="layers" [series]="1" [deltaCaption]="biggestCaption()" />
        <ui-stat
          label="Daily average"
          [value]="total() / days()"
          prefix="৳"
          icon="calendar"
          [series]="4"
          [deltaCaption]="visible().length + ' vouchers over ' + days() + ' days'"
        />
        <ui-stat
          label="Unclassified"
          [value]="unclassified()"
          prefix="৳"
          icon="alert"
          [series]="5"
          [upIsGood]="false"
          deltaCaption="Particulars matching no registered expense"
        />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find an expense"
        placeholder="Voucher, particulars, head…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-48">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="er-head">Head</label>
          <select id="er-head" class="ctl" [value]="headFilter()" (change)="headFilter.set($any($event.target).value)">
            <option value="">All heads</option>
            @for (name of headOptions(); track name) {
              <option [value]="name">{{ name }}</option>
            }
          </select>
        </div>
      </ui-filter-bar>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <ui-card heading="Spending by head" subheading="Share of the period's withdrawals" icon="pie">
          @if (store.loading()) {
            <ui-skeleton [count]="1" [height]="200" />
          } @else if (mix().length) {
            <ui-donut [data]="mix()" caption="Spent" ariaLabel="Spending by expense head" />
          } @else {
            <ui-empty title="Nothing spent in this window" icon="pie" />
          }
        </ui-card>

        <ui-card heading="Top expenses" subheading="The eight biggest costs in the period" icon="chart">
          @if (store.loading()) {
            <ui-skeleton [count]="6" [height]="28" />
          } @else if (topLines().length) {
            <ul class="space-y-3">
              @for (line of topLines(); track line.key; let i = $index) {
                <li class="stagger flex items-center gap-3" [style.--i]="i">
                  <span class="w-36 shrink-0 truncate text-[12.5px] text-muted" [title]="line.expenseName + ' · ' + line.headName">
                    {{ line.expenseName }}
                  </span>
                  <ui-meter
                    class="block w-full"
                    [value]="line.amount"
                    [max]="maxLine()"
                    [color]="line.registered ? 'var(--viz-2)' : 'var(--viz-5)'"
                    [ariaLabel]="'Spent on ' + line.expenseName"
                  />
                  <span class="num w-24 shrink-0 text-right text-[12.5px] font-medium text-ink">{{ currency(line.amount) }}</span>
                </li>
              }
            </ul>
          } @else {
            <ui-empty title="No expenses to compare" icon="chart" />
          }
        </ui-card>
      </div>

      @if (view() === 'expense') {
        <ui-table
          [rows]="lines()"
          [columns]="expenseColumns"
          [loading]="store.loading()"
          [error]="store.error()"
          [pageSize]="15"
          [trackBy]="trackLine"
          [initialSort]="{ key: 'amount', direction: 'desc' }"
          emptyTitle="No withdrawals in this window"
          emptyMessage="Widen the date range, or record a withdrawal under Deposits & withdrawals."
        />
      } @else {
        <ui-table
          [rows]="visible()"
          [columns]="voucherColumns()"
          [loading]="store.loading()"
          [error]="store.error()"
          [pageSize]="15"
          [trackBy]="trackVoucher"
          [initialSort]="{ key: 'voucherDate', direction: 'desc' }"
          emptyTitle="No withdrawals in this window"
          emptyMessage="Widen the date range, or record a withdrawal under Deposits & withdrawals."
        />
      }
    </div>
  `,
})
export class ExpenseReportPage {
  protected readonly viewOptions = VIEW_OPTIONS;
  protected readonly expenseColumns = EXPENSE_COLUMNS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly primaryLink = buttonClass('primary', 'md');
  protected readonly currency = currency;
  protected readonly dateRange = dateRange;
  protected readonly trackLine = (row: ExpenseLine) => row.key;
  protected readonly trackVoucher = (row: ExpenseVoucher) => row.id;

  private readonly state = watch(lookupStore);
  protected readonly store = new ListStore<DepositWithdraw>((filter) => posApi.depositWithdrawals.search(filter));
  protected readonly view = signal<View>('expense');
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -29));
  protected readonly to = signal(today());
  protected readonly headFilter = signal('');

  private readonly classify = computed(() => expenseClassifier(this.state().expenseNames, this.state().expenseHeads));

  private accountNameOf(row: DepositWithdraw): string {
    const state = this.state();
    return (
      row.accountName ||
      (row.mode === 'Cash' ? state.cashAccounts : state.bankAccounts).find((account) => account.id === row.accountId)?.name ||
      ''
    );
  }

  /** Every withdrawal in the window, filed. The API is asked for withdrawals only; this holds if it ignores that. */
  private readonly vouchers = computed<ExpenseVoucher[]>(() => {
    const classify = this.classify();
    return this.store
      .rows()
      .filter((row) => row.voucherType === 'Withdrawal')
      .map((row) => {
        const match = classify(row.particulars);
        return {
          ...row,
          headName: match.headName,
          expenseName: match.expense?.name ?? (row.particulars.trim() || 'No particulars'),
          registered: !!match.expense,
        };
      });
  });

  protected readonly visible = computed(() => {
    const needle = this.search().toLowerCase();
    const headFilter = this.headFilter();
    return this.vouchers().filter(
      (row) =>
        (!headFilter || row.headName === headFilter) &&
        (!needle || `${row.voucherNo} ${row.particulars} ${row.headName} ${row.referenceNo} ${row.remarks}`.toLowerCase().includes(needle)),
    );
  });

  protected readonly total = computed(() => sum(this.visible(), (row) => row.amount));

  protected readonly lines = computed<ExpenseLine[]>(() => {
    const byKey = new Map<string, ExpenseLine>();
    for (const row of this.visible()) {
      const key = `${row.headName}::${textKey(row.expenseName)}`;
      const line = byKey.get(key) ?? {
        key,
        headName: row.headName,
        expenseName: row.expenseName,
        registered: row.registered,
        count: 0,
        amount: 0,
        share: 0,
        lastPaid: '',
      };
      line.count += 1;
      line.amount = round2(line.amount + row.amount);
      if (row.voucherDate > line.lastPaid) line.lastPaid = row.voucherDate;
      byKey.set(key, line);
    }
    const all = [...byKey.values()];
    const grand = sum(all, (line) => line.amount);
    return all.map((line) => ({ ...line, share: grand ? (line.amount / grand) * 100 : 0 })).sort((a, b) => b.amount - a.amount);
  });

  private readonly heads = computed(() => {
    const byHead = new Map<string, { headName: string; amount: number; count: number; lines: ExpenseLine[] }>();
    for (const line of this.lines()) {
      const head = byHead.get(line.headName) ?? { headName: line.headName, amount: 0, count: 0, lines: [] };
      head.amount = round2(head.amount + line.amount);
      head.count += line.count;
      head.lines.push(line);
      byHead.set(line.headName, head);
    }
    // Unclassified spending always comes last, whatever its size.
    return [...byHead.values()].sort(
      (a, b) => Number(a.headName === UNCLASSIFIED) - Number(b.headName === UNCLASSIFIED) || b.amount - a.amount,
    );
  });

  protected readonly days = computed(() =>
    Math.max(1, Math.round((Date.parse(this.to()) - Date.parse(this.from())) / 86_400_000) + 1),
  );
  protected readonly unclassified = computed(() =>
    sum(
      this.visible().filter((row) => !row.registered),
      (row) => row.amount,
    ),
  );
  protected readonly mix = computed<Point[]>(() => this.heads().map((head) => ({ label: head.headName, value: head.amount })));
  protected readonly topLines = computed(() => this.lines().slice(0, 8));
  protected readonly maxLine = computed(() => Math.max(1, ...this.topLines().map((line) => line.amount)));
  protected readonly biggest = computed(() => this.heads().find((head) => head.headName !== UNCLASSIFIED));
  protected readonly biggestCaption = computed(() => {
    const biggest = this.biggest();
    const total = this.total();
    return biggest ? `${biggest.headName} · ${percent(total ? (biggest.amount / total) * 100 : 0)}` : 'No filed expenses';
  });

  /** Head names for the filter: every registered head, plus any found only in the period. */
  protected readonly headOptions = computed(() => {
    const names = new Set(this.state().expenseHeads.map((head) => head.name));
    for (const row of this.vouchers()) names.add(row.headName);
    return [...names].sort((a, b) => Number(a === UNCLASSIFIED) - Number(b === UNCLASSIFIED) || a.localeCompare(b));
  });

  protected readonly voucherColumns = computed<Column<ExpenseVoucher>[]>(() => {
    this.state();
    return [
      { key: 'voucherNo', header: 'Voucher', value: (row) => row.voucherNo, kind: 'mono', width: '130px' },
      { key: 'voucherDate', header: 'Date', value: (row) => row.voucherDate, kind: 'date', width: '120px' },
      {
        key: 'particulars',
        header: 'Particulars',
        value: (row) => row.particulars || '—',
        kind: 'strong',
        sub: (row) => [row.headName, row.referenceNo, row.remarks].filter(Boolean).join(' · '),
      },
      {
        key: 'account',
        header: 'Paid from',
        value: (row) => [row.mode, this.accountNameOf(row)].filter(Boolean).join(' · '),
        hideOnMobile: true,
      },
      { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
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
    void this.store.load({ voucherType: 'Withdrawal', fromDate: this.from(), toDate: this.to() });
  }

  private expenseRows() {
    return this.lines().map((line) => ({
      Head: line.headName,
      Expense: line.expenseName,
      Vouchers: line.count,
      'Last paid': line.lastPaid,
      Amount: line.amount,
      'Share %': Math.round(line.share * 10) / 10,
    }));
  }

  private voucherRows() {
    return this.visible().map((row) => ({
      Voucher: row.voucherNo,
      Date: row.voucherDate,
      Head: row.headName,
      Expense: row.expenseName,
      Particulars: row.particulars,
      Mode: row.mode,
      Account: this.accountNameOf(row),
      Amount: row.amount,
      Reference: row.referenceNo,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    const vouchers = this.view() === 'voucher';
    downloadCsv(vouchers ? 'expense-vouchers' : 'expense-report', vouchers ? this.voucherRows() : this.expenseRows());
  }

  protected printReport(): void {
    const view = this.view();
    const heads = this.heads();
    const total = this.total();
    print.report({
      title: 'Expense report',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'expense-report',
      landscape: view === 'voucher',
      filters: [
        { label: 'Head', value: this.headFilter() || 'All heads' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Total spent', value: currency(total) },
        { label: 'Vouchers', value: String(this.visible().length) },
        { label: 'Daily average', value: currency(total / this.days()) },
        { label: 'Unclassified', value: currency(this.unclassified()) },
      ],
      sections:
        view === 'voucher'
          ? [{ rows: this.voucherRows(), totals: { Amount: total }, emptyMessage: 'No withdrawals in this window.' }]
          : heads.length
            ? heads.map((head) => ({
                heading: `${head.headName} · ${currency(head.amount)}`,
                rows: head.lines.map((line) => ({
                  Expense: line.expenseName,
                  Vouchers: line.count,
                  'Last paid': line.lastPaid,
                  Amount: line.amount,
                  'Share %': Math.round(line.share * 10) / 10,
                })),
                totals: { Vouchers: head.count, Amount: head.amount },
              }))
            : [{ rows: [], emptyMessage: 'No withdrawals in this window.' }],
    });
  }
}
