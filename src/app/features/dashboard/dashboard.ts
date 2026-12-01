import { Component, computed, effect, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiCan } from '../../shared/directives/can';
import { addDays, currency, money, prettyDate, shortDate, sum, today } from '@/lib/format';
import { isBackgroundRefresh, liveRefresh } from '@/lib/live-refresh';
import { lookup, lookups } from '@/lib/lookups';
import type {
  CashBookRow,
  DailySalesRow,
  GrossProfitRow,
  PartyBalanceRow,
  SalesEntry,
  StockRow,
  TopItemRow,
} from '@/lib/models';
import { withItemCosts } from '@/lib/normalize';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { buttonClass } from '@/ui/button';
import { UiColumns, UiDonut, UiMeter, type Point } from '@/ui/charts';
import { UiIcon } from '@/ui/icon';
import { UiSegmented } from '@/ui/overlays';
import { UiBadge, UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';

type Range = 7 | 30 | 90;

const RANGE_OPTIONS = [
  { value: 7 as Range, label: '7 days' },
  { value: 30 as Range, label: '30 days' },
  { value: 90 as Range, label: '90 days' },
];

const TH = 'px-4 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

interface Books {
  daily: DailySalesRow[];
  previous: DailySalesRow[];
  profits: GrossProfitRow[];
  top: TopItemRow[];
  balances: PartyBalanceRow[];
  accounts: CashBookRow[];
  recent: SalesEntry[];
  stock: StockRow[];
}

const EMPTY_BOOKS: Books = {
  daily: [],
  previous: [],
  profits: [],
  top: [],
  balances: [],
  accounts: [],
  recent: [],
  stock: [],
};

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, UiCan, UiColumns, UiDonut, UiMeter, UiIcon, UiSegmented, UiBadge, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat],
  template: `
    <div class="space-y-5">
      <ui-page-header icon="dashboard" title="Dashboard" [subtitle]="'Trading performance for ' + rangeLabel()">
        <ui-segmented [options]="rangeOptions" [(value)]="range" ariaLabel="Reporting period" />
        <button type="button" [class]="outlineButton" (click)="printPdf()">
          <ui-icon name="printer" [size]="17" />
          Print / PDF
        </button>
        <a *uiCan="'create'; menu: 'Sales Entry'" [class]="primaryLink" routerLink="/pos">
          <ui-icon name="zap" [size]="17" />
          Open terminal
        </a>
      </ui-page-header>

      <!-- Headline figures -->
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ui-stat
          label="Net sales"
          [value]="netSales()"
          prefix="৳"
          icon="receipt"
          [series]="1"
          [delta]="salesDelta()"
          [deltaCaption]="'vs previous ' + range() + ' days'"
          [trend]="salesTrend()"
        />
        <ui-stat
          label="Gross profit"
          [value]="profit()"
          prefix="৳"
          icon="trendUp"
          [series]="3"
          [delta]="marginPercent()"
          deltaCaption="Average margin on sales"
          [trend]="profitTrend()"
        />
        <ui-stat
          label="Receivables"
          [value]="receivables()"
          prefix="৳"
          icon="wallet"
          [series]="2"
          [upIsGood]="false"
          [delta]="overdueShare()"
          deltaCaption="Share of customers carrying a balance"
        />
        <ui-stat
          label="Cash & bank"
          [value]="liquidity()"
          prefix="৳"
          icon="bank"
          [series]="6"
          [deltaCaption]="books().accounts.length + ' accounts in the book'"
        />
      </div>

      <!-- Sales trend + category mix -->
      <div class="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <ui-card heading="Net sales by day" [subheading]="rangeLabel()" icon="chart" [padded]="false">
          <div card-actions class="hidden text-right sm:block">
            <p class="text-[11px] tracking-wide text-faint uppercase">Busiest day</p>
            <p class="text-[13px] font-semibold text-ink">{{ busiestDay() }}</p>
          </div>
          <div class="p-4">
            @if (loading()) {
              <ui-skeleton [count]="1" [height]="200" />
            } @else if (salesSeries().length) {
              <ui-columns [data]="salesSeries()" [height]="210" color="var(--viz-1)" ariaLabel="Net sales by day" />
            } @else {
              <ui-empty title="No sales in this window" icon="receipt" />
            }
          </div>
        </ui-card>

        <ui-card heading="Sales mix by category" icon="pie">
          @if (loading()) {
            <ui-skeleton [count]="4" [height]="26" />
          } @else if (categoryMix().length) {
            <ui-donut [data]="categoryMix()" caption="Net sales" />
          } @else {
            <ui-empty title="Nothing sold yet" icon="tag" />
          }
        </ui-card>
      </div>

      <!-- Best sellers + low stock -->
      <div class="grid gap-4 xl:grid-cols-2">
        <ui-card heading="Best sellers" subheading="Ranked by value" icon="sparkles">
          <a card-actions [class]="ghostLink" routerLink="/reports/top-items">Full report</a>
          @if (loading()) {
            <ui-skeleton [count]="5" [height]="34" />
          } @else if (bestSellers().length) {
            <ol class="space-y-3.5">
              @for (item of bestSellers(); track item.itemId; let i = $index) {
                <li class="stagger flex items-center gap-3" [style.--i]="i">
                  <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-[12px] font-semibold text-muted">
                    {{ i + 1 }}
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-baseline justify-between gap-3">
                      <p class="truncate text-[13.5px] font-medium text-ink">{{ item.itemName }}</p>
                      <p class="num shrink-0 text-[13px] font-semibold text-ink">{{ money(item.amount) }}</p>
                    </div>
                    <div class="mt-1.5 flex items-center gap-2.5">
                      <ui-meter
                        class="block w-full"
                        [value]="item.amount"
                        [max]="topAmount()"
                        color="var(--viz-1)"
                        [ariaLabel]="item.itemName + ' share of sales'"
                      />
                      <span class="num w-16 shrink-0 text-right text-[11.5px] text-faint">{{ item.quantity }} {{ item.quantity === 1 ? 'unit' : 'units' }}</span>
                    </div>
                  </div>
                </li>
              }
            </ol>
          } @else {
            <ui-empty title="No item sales in range" icon="box" />
          }
        </ui-card>

        <ui-card heading="Reorder watchlist" subheading="At or below reorder level" icon="alert">
          <a card-actions [class]="ghostLink" routerLink="/inventory/stock">Stock balance</a>
          @if (loading()) {
            <ui-skeleton [count]="5" [height]="34" />
          } @else if (lowStock().length) {
            <ul class="divide-y divide-line">
              @for (row of lowStock(); track row.itemId + '-' + row.branchId; let i = $index) {
                <li class="stagger flex items-center gap-3 py-2.5 first:pt-0" [style.--i]="i">
                  <span
                    [class]="'grid size-9 shrink-0 place-items-center rounded-xl ' + (row.balance <= 0 ? 'bg-neg-soft text-neg' : 'bg-warn-soft text-warn')"
                  >
                    <ui-icon name="box" [size]="16" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[13.5px] font-medium text-ink">{{ row.itemName }}</p>
                    <p class="truncate text-[12px] text-faint">{{ row.branchName }} · reorder at {{ row.reorderQuantity }}</p>
                  </div>
                  <ui-badge [tone]="row.balance <= 0 ? 'neg' : 'warn'">{{ row.balance }} left</ui-badge>
                </li>
              }
            </ul>
          } @else {
            <ui-empty title="Every item is above its reorder level" message="Nothing needs restocking right now." icon="checkCircle" />
          }
        </ui-card>
      </div>

      <!-- Recent invoices -->
      <ui-card heading="Latest invoices" icon="receipt" [padded]="false">
        <a card-actions [class]="ghostLink" routerLink="/sales/invoices">All invoices</a>
        @if (loading()) {
          <div class="p-4">
            <ui-skeleton [count]="5" [height]="40" />
          </div>
        } @else {
          <div class="relative overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead>
                <tr class="border-b border-line bg-surface-2/60">
                  <th [class]="th">Invoice</th>
                  <th [class]="th">Customer</th>
                  <th [class]="th + ' hidden md:table-cell'">Date</th>
                  <th [class]="th + ' text-right'">Net</th>
                  <th [class]="th + ' text-right'">Due</th>
                </tr>
              </thead>
              <tbody>
                @for (invoice of books().recent; track invoice.id; let i = $index) {
                  <tr class="stagger border-b border-line/70 last:border-0 hover:bg-surface-2/60" [style.--i]="i">
                    <td class="px-4 py-2.5 font-mono text-[12.5px] text-brand-text">{{ invoice.invoiceNo }}</td>
                    <td class="px-4 py-2.5 font-medium text-ink">{{ invoice.customerName ?? 'Walk-in' }}</td>
                    <td class="hidden px-4 py-2.5 text-muted md:table-cell">{{ prettyDate(invoice.invoiceDate) }}</td>
                    <td class="num px-4 py-2.5 text-right font-medium">{{ money(invoice.netAmount) }}</td>
                    <td class="px-4 py-2.5 text-right">
                      @if ((invoice.dueAmount ?? 0) > 0.5) {
                        <ui-badge tone="warn">{{ money(invoice.dueAmount) }}</ui-badge>
                      } @else {
                        <ui-badge tone="pos">Settled</ui-badge>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5">
                      <ui-empty title="No invoices yet" icon="receipt" />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </ui-card>
    </div>
  `,
})
export class DashboardPage {
  protected readonly rangeOptions = RANGE_OPTIONS;
  protected readonly th = TH;
  protected readonly ghostLink = buttonClass('ghost', 'sm');
  protected readonly outlineButton = buttonClass('outline', 'md');
  protected readonly primaryLink = buttonClass('primary', 'md');
  protected readonly money = money;
  protected readonly prettyDate = prettyDate;

  private readonly items = lookup('items');
  protected readonly range = signal<Range>(30);
  protected readonly loading = signal(true);
  protected readonly books = signal<Books>(EMPTY_BOOKS);
  private latestLoad = 0;

  protected readonly rangeLabel = computed(() => `${shortDate(addDays(today(), -(this.range() - 1)))} – ${shortDate(today())}`);

  protected readonly netSales = computed(() => sum(this.books().daily, (row) => row.netAmount));
  protected readonly profit = computed(() => sum(this.books().profits, (row) => row.profit));
  protected readonly receivables = computed(() =>
    sum(
      this.books().balances.filter((row) => row.balance > 0),
      (row) => row.balance,
    ),
  );
  protected readonly liquidity = computed(() => sum(this.books().accounts, (row) => row.balance));
  private readonly previousSales = computed(() => sum(this.books().previous, (row) => row.netAmount));
  protected readonly salesDelta = computed(() => {
    const previous = this.previousSales();
    return previous ? ((this.netSales() - previous) / previous) * 100 : null;
  });
  protected readonly marginPercent = computed(() => {
    const base = sum(this.books().profits, (row) => row.salesAmount);
    return base ? (this.profit() / base) * 100 : 0;
  });
  protected readonly overdueShare = computed(() => {
    const balances = this.books().balances;
    return balances.length ? (balances.filter((row) => row.balance > 0).length / balances.length) * 100 : 0;
  });
  protected readonly salesTrend = computed(() => this.books().daily.slice(-12).map((row) => row.netAmount));
  protected readonly profitTrend = computed(() => this.books().profits.slice(-12).map((row) => row.profit));

  protected readonly salesSeries = computed<Point[]>(() =>
    this.books().daily.map((row) => ({ label: shortDate(row.date), value: row.netAmount })),
  );
  protected readonly busiestDay = computed(() => {
    const best = [...this.books().daily].sort((a, b) => b.netAmount - a.netAmount)[0] as DailySalesRow | undefined;
    return best ? `${shortDate(best.date)} · ${currency(best.netAmount)}` : '—';
  });
  protected readonly bestSellers = computed(() => this.books().top.slice(0, 6));
  protected readonly topAmount = computed(() => this.books().top[0]?.amount ?? 1);

  /** Category mix is derived from the item catalogue plus ranked item sales. */
  protected readonly categoryMix = computed<Point[]>(() => {
    const grouped = new Map<string, number>();
    const items = this.items();
    for (const row of this.books().top) {
      const category = items.find((item) => item.id === row.itemId)?.categoryName ?? 'Unclassified';
      grouped.set(category, (grouped.get(category) ?? 0) + row.amount);
    }
    return [...grouped.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  });

  /** Reorder levels live on the item master, not on the stock report. */
  protected readonly lowStock = computed(() =>
    withItemCosts(this.books().stock, this.items())
      .filter((row) => row.balance <= row.reorderQuantity)
      .sort((a, b) => a.balance - b.balance)
      .slice(0, 6),
  );

  constructor() {
    void lookups.ensure();
    // Re-reads the books whenever the reporting window changes.
    effect(() => {
      const range = this.range();
      untracked(() => void this.load(range));
    });
    liveRefresh(() => void this.load(this.range()));
  }

  private async load(span: Range): Promise<void> {
    const call = ++this.latestLoad;
    // A background poll updates the figures in place rather than flashing skeletons.
    const quiet = isBackgroundRefresh();
    if (!quiet) this.loading.set(true);
    const start = addDays(today(), -(span - 1));
    const end = today();
    // Each panel stands alone: one failing report must not blank the whole dashboard,
    // and a failed poll keeps the figures already on screen.
    const rows = <T>(result: PromiseSettledResult<T[] | null | undefined>, held: T[]): T[] =>
      result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : quiet ? held : [];
    const [daily, previous, profits, top, balances, accounts, recent, stock] = await Promise.allSettled([
      posApi.dailySales({ fromDate: start, toDate: end }),
      posApi.dailySales({ fromDate: addDays(start, -span), toDate: addDays(start, -1) }),
      posApi.grossProfit({ fromDate: start, toDate: end }),
      posApi.topItems({ fromDate: start, toDate: end, top: 8, rankBy: 'Value' }),
      posApi.customerBalances(),
      posApi.cashBalance(),
      // Only the latest few are shown, so read a recent window rather than every invoice ever posted.
      posApi.sales.search({ fromDate: addDays(end, -90), toDate: end }),
      posApi.stock(),
    ]);
    // A newer load (another reporting window, or a poll) has the say.
    if (call !== this.latestLoad) return;
    this.books.update((held) => ({
      daily: rows(daily, held.daily),
      previous: rows(previous, held.previous),
      profits: rows(profits, held.profits),
      top: rows(top, held.top),
      balances: rows(balances, held.balances),
      accounts: rows(accounts, held.accounts),
      recent: [...rows(recent, held.recent)]
        .sort((a, b) => String(b.invoiceDate).localeCompare(String(a.invoiceDate)) || b.id - a.id)
        .slice(0, 8),
      stock: rows(stock, held.stock),
    }));
    this.loading.set(false);
  }

  /** The dashboard as a one-page management summary. */
  protected printPdf(): void {
    const books = this.books();
    print.report({
      title: 'Trading summary',
      subtitle: this.rangeLabel(),
      filename: 'trading-summary',
      filters: [{ label: 'Window', value: `Last ${this.range()} days` }],
      summary: [
        { label: 'Net sales', value: currency(this.netSales()) },
        { label: 'Gross profit', value: currency(this.profit()) },
        { label: 'Receivables', value: currency(this.receivables()) },
        { label: 'Cash & bank', value: currency(this.liquidity()) },
      ],
      sections: [
        {
          heading: 'Best sellers',
          rows: this.bestSellers().map((row) => ({ Item: row.itemName, Units: row.quantity, Revenue: row.amount })),
          emptyMessage: 'Nothing sold in this window.',
        },
        {
          heading: 'Cash & bank balances',
          rows: books.accounts.map((row) => ({
            Account: row.accountName,
            Mode: row.mode,
            In: row.inflow,
            Out: row.outflow,
            Balance: row.balance,
          })),
          totals: { Balance: this.liquidity() },
          emptyMessage: 'No accounts configured.',
        },
        {
          heading: 'Below reorder level',
          rows: this.lowStock().map((row) => ({
            Item: row.itemName,
            Branch: row.branchName,
            Balance: row.balance,
            'Reorder at': row.reorderQuantity,
          })),
          emptyMessage: 'Nothing is below its reorder level.',
        },
        {
          heading: 'Recent invoices',
          rows: books.recent.map((row) => ({
            Invoice: row.invoiceNo,
            Date: row.invoiceDate,
            Customer: row.customerName ?? 'Walk-in',
            Net: row.netAmount ?? 0,
            Due: row.dueAmount ?? 0,
          })),
          emptyMessage: 'No invoices raised yet.',
        },
      ],
    });
  }
}
