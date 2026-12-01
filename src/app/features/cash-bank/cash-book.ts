import { Component, computed, effect, signal, untracked } from '@angular/core';
import { addDays, currency, dateRange, downloadCsv, money, sum, today } from '@/lib/format';
import { isBackgroundRefresh } from '@/lib/live-refresh';
import type { CashBookRow, CashLedgerRow, PaymentMode } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { UiDonut, type Point } from '@/ui/charts';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

const COLUMNS: Column<CashLedgerRow>[] = [
  { key: 'date', header: 'Date', value: (row) => row.date, kind: 'date', width: '120px' },
  { key: 'documentNo', header: 'Document', value: (row) => row.documentNo, kind: 'mono', width: '130px' },
  { key: 'particulars', header: 'Particulars', value: (row) => row.particulars, kind: 'strong', sub: (row) => row.accountName },
  {
    key: 'transactionType',
    header: 'Direction',
    value: (row) => (row.transactionType === 'In' ? 'Money in' : 'Money out'),
    kind: 'badge',
    tone: (row) => (row.transactionType === 'In' ? 'pos' : 'neg'),
    hideOnMobile: true,
  },
  { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
  { key: 'balance', header: 'Running', value: (row) => row.balance, kind: 'money', align: 'right', hideOnMobile: true },
];

const TH = 'px-4 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

@Component({
  selector: 'app-cash-book',
  imports: [UiDonut, UiFilterBar, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="bank"
        title="Cash book"
        subtitle="What every document did to your cash and bank accounts. Nothing is posted here directly."
      />

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat label="Cash in hand" [value]="cashTotal()" prefix="৳" icon="money" [series]="3" />
        <ui-stat label="Cash at bank" [value]="bankTotal()" prefix="৳" icon="bank" [series]="1" />
        <ui-stat label="Money in" [value]="inflow()" prefix="৳" icon="arrowDownRight" [series]="6" />
        <ui-stat label="Money out" [value]="outflow()" prefix="৳" icon="arrowUpRight" [series]="2" [upIsGood]="false" />
      </div>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <ui-card heading="Account balances" subheading="Opening plus every movement" icon="wallet" [padded]="false">
          @if (loading() && !balances().length) {
            <div class="p-4">
              <ui-skeleton [count]="4" [height]="40" />
            </div>
          } @else {
            <div class="relative overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead>
                  <tr class="border-b border-line bg-surface-2/60">
                    <th [class]="th">Account</th>
                    <th [class]="th + ' text-right'">Opening</th>
                    <th [class]="th + ' text-right'">In</th>
                    <th [class]="th + ' text-right'">Out</th>
                    <th [class]="th + ' text-right'">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of balances(); track row.mode + '-' + row.accountId; let i = $index) {
                    <tr class="stagger border-b border-line/70 last:border-0 hover:bg-surface-2/50" [style.--i]="i">
                      <td class="px-4 py-2.5">
                        <p class="font-medium text-ink">{{ row.accountName }}</p>
                        <p class="text-[11.5px] text-faint">{{ row.mode }}</p>
                      </td>
                      <td class="num px-4 py-2.5 text-right text-muted">{{ money(row.opening) }}</td>
                      <td class="num px-4 py-2.5 text-right text-pos">{{ money(row.inflow) }}</td>
                      <td class="num px-4 py-2.5 text-right text-neg">{{ money(row.outflow) }}</td>
                      <td class="num px-4 py-2.5 text-right font-semibold text-ink">{{ money(row.balance) }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr class="border-t-2 border-line bg-surface-2/60 font-semibold">
                    <td class="px-4 py-2.5">All accounts</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(openingTotal()) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(inflow()) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(outflow()) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(balanceTotal()) }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          }
        </ui-card>

        <ui-card heading="Where the money sits" icon="pie">
          @if (balances().length) {
            <ui-donut [data]="mix()" caption="Balance" />
          } @else {
            <ui-empty title="No accounts yet" icon="bank" />
          }
        </ui-card>
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a movement"
        placeholder="Document number or particulars…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printPdf()"
      >
        <div class="w-36">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="cb-mode">Mode</label>
          <select id="cb-mode" class="ctl" [value]="mode()" (change)="mode.set($any($event.target).value)">
            <option value="">Cash &amp; bank</option>
            <option value="Cash">Cash only</option>
            <option value="Bank">Bank only</option>
          </select>
        </div>
        <div class="w-36">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="cb-direction">Direction</label>
          <select id="cb-direction" class="ctl" [value]="direction()" (change)="direction.set($any($event.target).value)">
            <option value="">In &amp; out</option>
            <option value="In">Money in</option>
            <option value="Out">Money out</option>
          </select>
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="loading()"
        [pageSize]="20"
        emptyTitle="No movements in this window"
        emptyMessage="Widen the date range, or clear the filters."
      />
    </div>
  `,
})
export class CashBookPage {
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly money = money;

  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -30));
  protected readonly to = signal(today());
  protected readonly mode = signal<'' | PaymentMode>('');
  protected readonly direction = signal<'' | 'In' | 'Out'>('');
  protected readonly loading = signal(true);
  protected readonly balances = signal<CashBookRow[]>([]);
  private readonly ledger = signal<CashLedgerRow[]>([]);

  /** A slow answer for earlier filters or a poll must not overwrite a newer one. */
  private latestLoad = 0;

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.ledger().filter((row) =>
      needle ? `${row.documentNo} ${row.particulars} ${row.accountName}`.toLowerCase().includes(needle) : true,
    );
  });
  protected readonly cashTotal = computed(() =>
    sum(
      this.balances().filter((row) => row.mode === 'Cash'),
      (row) => row.balance,
    ),
  );
  protected readonly bankTotal = computed(() =>
    sum(
      this.balances().filter((row) => row.mode === 'Bank'),
      (row) => row.balance,
    ),
  );
  protected readonly openingTotal = computed(() => sum(this.balances(), (row) => row.opening));
  protected readonly balanceTotal = computed(() => sum(this.balances(), (row) => row.balance));
  protected readonly inflow = computed(() => sum(this.balances(), (row) => row.inflow));
  protected readonly outflow = computed(() => sum(this.balances(), (row) => row.outflow));
  protected readonly mix = computed<Point[]>(() =>
    this.balances()
      .filter((row) => row.balance > 0)
      .map((row) => ({ label: row.accountName, value: row.balance })),
  );

  constructor() {
    effect(() => {
      this.from();
      this.to();
      this.mode();
      this.direction();
      untracked(() => void this.reload());
    });
  }

  protected async reload(): Promise<void> {
    const call = ++this.latestLoad;
    if (!isBackgroundRefresh()) this.loading.set(true);
    try {
      const [balanceRows, ledgerRows] = await Promise.all([
        posApi.cashBalance({ asOnDate: this.to() }),
        posApi.cashLedger({
          fromDate: this.from(),
          toDate: this.to(),
          mode: this.mode() || null,
          transactionType: this.direction() || null,
        }),
      ]);
      if (call !== this.latestLoad) return;
      this.balances.set(balanceRows ?? []);
      this.ledger.set(ledgerRows ?? []);
    } catch {
      /* surfaced by the transport */
    } finally {
      if (call === this.latestLoad) this.loading.set(false);
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Date: row.date,
      Document: row.documentNo,
      Particulars: row.particulars,
      Mode: row.mode,
      Account: row.accountName,
      Direction: row.transactionType,
      Amount: row.amount,
      Balance: row.balance,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('cash-book', this.reportRows());
  }

  /** Balances and movements together — the cash book as it is kept on paper. */
  protected printPdf(): void {
    print.report({
      title: 'Cash book',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'cash-book',
      landscape: true,
      filters: [
        { label: 'Mode', value: this.mode() || 'Cash & bank' },
        { label: 'Direction', value: this.direction() || 'In & out' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Cash in hand', value: currency(this.cashTotal()) },
        { label: 'Cash at bank', value: currency(this.bankTotal()) },
        { label: 'Money in', value: currency(this.inflow()) },
        { label: 'Money out', value: currency(this.outflow()) },
      ],
      sections: [
        {
          heading: 'Account balances',
          rows: this.balances().map((row) => ({
            Account: row.accountName,
            Mode: row.mode,
            Opening: row.opening,
            In: row.inflow,
            Out: row.outflow,
            Balance: row.balance,
          })),
          totals: { Opening: this.openingTotal(), In: this.inflow(), Out: this.outflow(), Balance: this.balanceTotal() },
          emptyMessage: 'No accounts configured.',
        },
        { heading: 'Movements', rows: this.reportRows(), emptyMessage: 'No movements in this window.' },
      ],
    });
  }
}
