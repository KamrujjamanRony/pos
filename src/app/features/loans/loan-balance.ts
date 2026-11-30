import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { currency, downloadCsv, prettyDate, sum, today } from '@/lib/format';
import { isBackgroundRefresh } from '@/lib/live-refresh';
import { toLoanBalanceRows } from '@/lib/loan';
import { lookup, lookups } from '@/lib/lookups';
import type { LoanBalanceRow, LoanParty } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

const COLUMNS: Column<LoanBalanceRow>[] = [
  { key: 'loanPartyName', header: 'Party', value: (row) => row.loanPartyName, kind: 'strong', sub: (row) => row.contactNumber },
  { key: 'taken', header: 'Taken', value: (row) => row.taken, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'repaid', header: 'Repaid', value: (row) => row.repaid, kind: 'money', align: 'right', hideOnMobile: true },
  {
    key: 'payable',
    header: 'We owe',
    value: (row) => row.payable,
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.payable > 0.5 ? 'warn' : 'neutral'),
    display: (row) => currency(row.payable),
  },
  { key: 'given', header: 'Given', value: (row) => row.given, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'collected', header: 'Collected', value: (row) => row.collected, kind: 'money', align: 'right', hideOnMobile: true },
  {
    key: 'receivable',
    header: 'They owe',
    value: (row) => row.receivable,
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.receivable > 0.5 ? 'info' : 'neutral'),
    display: (row) => currency(row.receivable),
  },
];

/** Every party, with what was taken, repaid, given and collected, and what is left each way. */
@Component({
  selector: 'app-loan-balance',
  imports: [RouterLink, UiCombobox, UiFilterBar, UiIcon, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="pie" title="Loan balance" [subtitle]="'What is owed each way, as at ' + prettyDate(asOfDate()) + '.'">
        <a [class]="outlineLink" routerLink="/loans/vouchers">
          <ui-icon name="handCoins" [size]="16" />
          Vouchers
        </a>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="We owe" [value]="payable()" prefix="৳" icon="arrowDownRight" [series]="2" [upIsGood]="false" deltaCaption="Loans taken, not yet repaid" />
        <ui-stat label="They owe us" [value]="receivable()" prefix="৳" icon="arrowUpRight" [series]="3" deltaCaption="Loans given, not yet collected" />
        <ui-stat
          label="Net position"
          [value]="abs(net())"
          [prefix]="net() < 0 ? '−৳' : '৳'"
          icon="layers"
          [series]="1"
          [deltaCaption]="net() < 0 ? 'We are a net borrower' : net() > 0 ? 'We are a net lender' : 'Square'"
        />
        <ui-stat label="Parties outstanding" [value]="outstandingCount()" format="integer" icon="building" [series]="4" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a party"
        placeholder="Party name or contact…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-56">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="lb-party">Party</label>
          <ui-combobox inputId="lb-party" [options]="parties()" [labelOf]="partyLabel" [keyOf]="idOf" [(value)]="partyId" placeholder="All parties" />
        </div>
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="lb-date">As of</label>
          <input id="lb-date" type="date" class="ctl" [value]="asOfDate()" (input)="asOfDate.set($any($event.target).value)" />
        </div>
        <label class="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[13px] text-muted">
          <input
            type="checkbox"
            class="size-4 accent-[var(--c-brand)]"
            [checked]="onlyOutstanding()"
            (change)="onlyOutstanding.set($any($event.target).checked)"
          />
          Outstanding only
        </label>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="loading()"
        [trackBy]="trackRow"
        [clickable]="true"
        (rowClick)="openLedger($event)"
        [emptyTitle]="onlyOutstanding() ? 'Nothing outstanding' : 'No loan activity yet'"
        [emptyMessage]="
          onlyOutstanding()
            ? 'Every loan is repaid and collected. Clear the filter to see settled parties.'
            : 'Post a loan voucher to see balances here.'
        "
      />

      <p class="flex items-center gap-2 text-[12.5px] text-faint">
        <ui-icon name="info" [size]="14" />
        Pick a row to open that party’s statement.
      </p>
    </div>
  `,
})
export class LoanBalancePage {
  private readonly router = inject(Router);
  protected readonly columns = COLUMNS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly prettyDate = prettyDate;
  protected readonly abs = Math.abs;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly partyLabel = (row: LoanParty) => row.name;
  protected readonly trackRow = (row: LoanBalanceRow) => row.loanPartyId;

  protected readonly parties = lookup('loanParties');
  private readonly rows = signal<LoanBalanceRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly search = signal('');
  protected readonly partyId = signal<number | string | null>(null);
  protected readonly asOfDate = signal(today());
  protected readonly onlyOutstanding = signal(true);

  /** A slow answer for earlier filters or a poll must not overwrite a newer one. */
  private latestLoad = 0;

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const onlyOutstanding = this.onlyOutstanding();
    return this.rows().filter(
      (row) =>
        (!onlyOutstanding || row.payable > 0.005 || row.receivable > 0.005) &&
        (!needle || `${row.loanPartyName} ${row.contactNumber}`.toLowerCase().includes(needle)),
    );
  });
  protected readonly payable = computed(() => sum(this.filtered(), (row) => row.payable));
  protected readonly receivable = computed(() => sum(this.filtered(), (row) => row.receivable));
  protected readonly net = computed(() => this.receivable() - this.payable());
  protected readonly outstandingCount = computed(
    () => this.filtered().filter((row) => row.payable > 0.5 || row.receivable > 0.5).length,
  );

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.partyId();
      this.asOfDate();
      this.onlyOutstanding();
      untracked(() => void this.reload());
    });
  }

  protected async reload(): Promise<void> {
    const call = ++this.latestLoad;
    const quiet = isBackgroundRefresh();
    if (!quiet) this.loading.set(true);
    const partyId = this.partyId();
    const asOfDate = this.asOfDate();
    try {
      const body = await posApi.loanBalance({
        loanPartyId: partyId === null ? null : Number(partyId),
        // The API's "as of" filter; both spellings the endpoints use are sent.
        asOfDate,
        asOnDate: asOfDate,
        onlyOutstanding: this.onlyOutstanding(),
      });
      if (call === this.latestLoad) this.rows.set(toLoanBalanceRows(body));
    } catch {
      if (!quiet && call === this.latestLoad) this.rows.set([]);
    } finally {
      if (call === this.latestLoad) this.loading.set(false);
    }
  }

  protected openLedger(row: LoanBalanceRow): void {
    void this.router.navigate(['/loans/ledger'], { queryParams: { partyId: row.loanPartyId } });
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Party: row.loanPartyName,
      Contact: row.contactNumber,
      Taken: row.taken,
      Repaid: row.repaid,
      'We owe': row.payable,
      Given: row.given,
      Collected: row.collected,
      'They owe': row.receivable,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('loan-balance', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Loan balance',
      subtitle: `As at ${prettyDate(this.asOfDate())}`,
      filename: 'loan-balance',
      landscape: true,
      filters: [
        { label: 'Party', value: this.parties().find((party) => party.id === Number(this.partyId()))?.name ?? 'All parties' },
        { label: 'Showing', value: this.onlyOutstanding() ? 'Outstanding only' : 'Every party' },
      ],
      summary: [
        { label: 'We owe', value: currency(this.payable()) },
        { label: 'They owe us', value: currency(this.receivable()) },
        { label: 'Net position', value: currency(this.net()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Taken: sum(filtered, (row) => row.taken),
            Repaid: sum(filtered, (row) => row.repaid),
            'We owe': this.payable(),
            Given: sum(filtered, (row) => row.given),
            Collected: sum(filtered, (row) => row.collected),
            'They owe': this.receivable(),
          },
          emptyMessage: 'Nothing outstanding.',
        },
      ],
    });
  }
}
