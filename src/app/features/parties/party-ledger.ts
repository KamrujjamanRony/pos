import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { addDays, currency, dateRange, downloadCsv, money, prettyDate, startOfMonth, sum, today } from '@/lib/format';
import { isBackgroundRefresh } from '@/lib/live-refresh';
import { lookupStore, lookups } from '@/lib/lookups';
import type { PartyBalanceRow, PartyLedgerRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { watch } from '@/lib/store';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiCard, UiEmpty, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

interface PartyOption {
  id: number;
  name: string;
  sub: string;
}

const COLUMNS: Column<PartyBalanceRow>[] = [
  { key: 'partyName', header: 'Name', value: (row) => row.partyName, kind: 'strong', sub: (row) => row.contact },
  { key: 'opening', header: 'Opening', value: (row) => row.opening, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'debit', header: 'Debit', value: (row) => row.debit, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'credit', header: 'Credit', value: (row) => row.credit, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'balance', header: 'Balance', value: (row) => row.balance, kind: 'money', align: 'right' },
  {
    key: 'state',
    header: 'State',
    value: (row) => (row.balance > 0.5 ? 'Outstanding' : row.balance < -0.5 ? 'In credit' : 'Clear'),
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.balance > 0.5 ? 'warn' : row.balance < -0.5 ? 'info' : 'pos'),
  },
];

const TH = 'px-4 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

@Component({
  selector: 'app-party-ledger',
  imports: [UiButton, UiCombobox, UiFilterBar, UiIcon, UiCard, UiEmpty, UiPageHeader, UiSkeleton, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        [icon]="isCustomer() ? 'users' : 'inbox'"
        [title]="isCustomer() ? 'Customer ledger' : 'Supplier ledger'"
        [subtitle]="isCustomer() ? 'Who owes you, and the statement behind each balance.' : 'Who you owe, and the statement behind each balance.'"
      />

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat
          [label]="isCustomer() ? 'Total receivable' : 'Total payable'"
          [value]="outstanding()"
          prefix="৳"
          icon="wallet"
          [series]="2"
          [upIsGood]="false"
        />
        <ui-stat
          [label]="isCustomer() ? 'Customers with a balance' : 'Suppliers with a balance'"
          [value]="withBalance()"
          format="integer"
          icon="users"
          [series]="1"
          [upIsGood]="false"
        />
        <ui-stat
          label="Largest single balance"
          [value]="top()?.balance ?? 0"
          prefix="৳"
          icon="alert"
          [series]="4"
          [deltaCaption]="top()?.partyName ?? ''"
          [upIsGood]="false"
        />
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        [searchLabel]="isCustomer() ? 'Find a customer' : 'Find a supplier'"
        placeholder="Search by name…"
        (refresh)="refreshAll()"
        (exported)="exportCsv()"
        (printed)="printPdf()"
      >
        <div class="w-64">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="pl-party">Statement for</label>
          <ui-combobox
            inputId="pl-party"
            [options]="parties()"
            [labelOf]="partyLabel"
            [keyOf]="partyKey"
            [subOf]="partySub"
            [(value)]="partyId"
            placeholder="All parties (balance list)"
          />
        </div>
      </ui-filter-bar>

      @if (partyId()) {
        <ui-card
          [heading]="selectedName() + ' — statement'"
          [subheading]="prettyDate(from()) + ' to ' + prettyDate(to())"
          icon="file"
          [padded]="false"
        >
          <div card-actions class="flex items-center gap-3">
            <div class="text-right">
              <p class="text-[11px] tracking-wide text-faint uppercase">Closing balance</p>
              <p [class]="'num text-[15px] font-semibold ' + (closing() > 0 ? 'text-warn' : 'text-pos')">{{ currency(closing()) }}</p>
            </div>
            <ui-button variant="outline" size="sm" icon="printer" (pressed)="printStatement()">Print statement</ui-button>
          </div>
          @if (statementLoading()) {
            <div class="p-4">
              <ui-skeleton [count]="6" [height]="38" />
            </div>
          } @else if (statement().length) {
            <div class="relative overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead>
                  <tr class="border-b border-line bg-surface-2/60">
                    <th [class]="th">Date</th>
                    <th [class]="th">Document</th>
                    <th [class]="th">Particulars</th>
                    <th [class]="th + ' text-right'">Debit</th>
                    <th [class]="th + ' text-right'">Credit</th>
                    <th [class]="th + ' text-right'">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of statement(); track $index; let i = $index) {
                    <tr class="stagger border-b border-line/70 last:border-0 hover:bg-surface-2/50" [style.--i]="i < 30 ? i : 30">
                      <td class="px-4 py-2 whitespace-nowrap text-muted">{{ prettyDate(row.date) }}</td>
                      <td class="px-4 py-2 font-mono text-[12.5px] text-brand-text">{{ row.documentNo }}</td>
                      <td class="px-4 py-2 text-ink">{{ row.particulars }}</td>
                      <td class="num px-4 py-2 text-right">{{ row.debit ? money(row.debit) : '—' }}</td>
                      <td class="num px-4 py-2 text-right">{{ row.credit ? money(row.credit) : '—' }}</td>
                      <td class="num px-4 py-2 text-right font-medium text-ink">{{ money(row.balance) }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr class="border-t-2 border-line bg-surface-2/60 font-semibold">
                    <td class="px-4 py-2.5" colspan="3">Totals</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(totalDebit()) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(totalCredit()) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(closing()) }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          } @else {
            <ui-empty title="No entries in this window" message="Widen the date range to see earlier activity." icon="file" />
          }
        </ui-card>
      } @else {
        <ui-table
          [rows]="filteredBalances()"
          [columns]="columns"
          [loading]="loading()"
          [clickable]="true"
          (rowClick)="partyId.set($event.partyId)"
          [trackBy]="trackParty"
          [initialSort]="{ key: 'balance', direction: 'desc' }"
          emptyTitle="No balances"
          emptyMessage="Everyone is settled."
        />
        <p class="flex items-center gap-2 text-[12.5px] text-faint">
          <ui-icon name="info" [size]="14" />
          Pick a row to open its statement.
        </p>
      }
    </div>
  `,
})
export class PartyLedgerPage {
  readonly kind = input.required<'customer' | 'supplier'>();

  private readonly route = inject(ActivatedRoute);
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly currency = currency;
  protected readonly money = money;
  protected readonly prettyDate = prettyDate;
  protected readonly partyLabel = (row: PartyOption) => row.name;
  protected readonly partyKey = (row: PartyOption) => row.id;
  protected readonly partySub = (row: PartyOption) => row.sub;
  protected readonly trackParty = (row: PartyBalanceRow) => row.partyId;

  private readonly state = watch(lookupStore);
  protected readonly isCustomer = computed(() => this.kind() === 'customer');

  protected readonly search = signal('');
  protected readonly from = signal(startOfMonth(new Date(addDays(today(), -60))));
  protected readonly to = signal(today());
  /** Deep link: /finance/customer-ledger?partyId=3 */
  protected readonly partyId = signal<number | string | null>(Number(this.route.snapshot.queryParamMap.get('partyId')) || null);
  protected readonly loading = signal(true);
  protected readonly statementLoading = signal(false);
  private readonly balances = signal<PartyBalanceRow[]>([]);
  protected readonly statement = signal<PartyLedgerRow[]>([]);
  /** The statement's own closing figure, which also covers an opening balance with no movements. */
  private readonly statementClosing = signal<number | null>(null);

  /** A slow statement for an earlier party, range or poll must not overwrite a newer one. */
  private latestStatement = 0;

  protected readonly parties = computed<PartyOption[]>(() =>
    this.isCustomer()
      ? this.state().customers.map((c) => ({ id: c.id, name: c.customerName, sub: c.contactNumber }))
      : this.state().suppliers.map((s) => ({ id: s.id, name: s.supplierName, sub: s.mobileNumber })),
  );
  protected readonly filteredBalances = computed(() => {
    const needle = this.search().toLowerCase();
    return this.balances().filter((row) => (needle ? row.partyName.toLowerCase().includes(needle) : true));
  });
  protected readonly outstanding = computed(() =>
    sum(
      this.balances().filter((row) => row.balance > 0),
      (row) => row.balance,
    ),
  );
  protected readonly withBalance = computed(() => this.balances().filter((row) => row.balance > 0.5).length);
  protected readonly top = computed<PartyBalanceRow | undefined>(() => [...this.balances()].sort((a, b) => b.balance - a.balance)[0]);
  protected readonly selectedName = computed(() => this.parties().find((party) => party.id === Number(this.partyId()))?.name ?? '');
  protected readonly totalDebit = computed(() => sum(this.statement(), (row) => row.debit));
  protected readonly totalCredit = computed(() => sum(this.statement(), (row) => row.credit));
  protected readonly closing = computed(() => this.statementClosing() ?? this.statement().at(-1)?.balance ?? 0);

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.isCustomer();
      untracked(() => void this.loadBalances());
    });
    effect(() => {
      const partyId = this.partyId();
      this.from();
      this.to();
      this.isCustomer();
      untracked(() => void this.loadStatement(partyId));
    });
  }

  private async loadBalances(): Promise<void> {
    if (!isBackgroundRefresh()) this.loading.set(true);
    try {
      this.balances.set((await (this.isCustomer() ? posApi.customerBalances() : posApi.supplierBalances())) ?? []);
    } catch {
      /* surfaced by the transport */
    } finally {
      this.loading.set(false);
    }
  }

  private async loadStatement(id: number | string | null): Promise<void> {
    const call = ++this.latestStatement;
    if (!id) {
      this.statement.set([]);
      this.statementClosing.set(null);
      this.statementLoading.set(false);
      return;
    }
    const quiet = isBackgroundRefresh();
    if (!quiet) this.statementLoading.set(true);
    try {
      const filter = { partyId: Number(id), fromDate: this.from(), toDate: this.to() };
      const ledger = await (this.isCustomer() ? posApi.customerLedger(filter) : posApi.supplierLedger(filter));
      if (call !== this.latestStatement) return;
      this.statement.set(ledger.rows);
      this.statementClosing.set(ledger.closing);
    } catch {
      if (quiet || call !== this.latestStatement) return;
      this.statement.set([]);
      this.statementClosing.set(null);
    } finally {
      if (call === this.latestStatement) this.statementLoading.set(false);
    }
  }

  protected refreshAll(): void {
    void this.loadBalances();
    void this.loadStatement(this.partyId());
  }

  private statementRows() {
    return this.statement().map((row) => ({
      Date: row.date,
      Document: row.documentNo,
      Particulars: row.particulars,
      Debit: row.debit,
      Credit: row.credit,
      Balance: row.balance,
    }));
  }

  private balanceRows() {
    return this.filteredBalances().map((row) => ({
      Name: row.partyName,
      Contact: row.contact,
      Opening: row.opening,
      Debit: row.debit,
      Credit: row.credit,
      Balance: row.balance,
    }));
  }

  protected exportCsv(): void {
    if (this.partyId()) downloadCsv(`${this.selectedName()}-statement`, this.statementRows());
    else downloadCsv(this.isCustomer() ? 'customer-balances' : 'supplier-balances', this.balanceRows());
  }

  /** The statement of account posted or emailed to one party. */
  protected printStatement(): void {
    const isCustomer = this.isCustomer();
    const selectedName = this.selectedName();
    const closing = this.closing();
    print.document({
      title: isCustomer ? 'Statement of account' : 'Supplier statement',
      documentNo: selectedName || '—',
      status: closing > 0.5 ? 'Outstanding' : 'Clear',
      filename: `${selectedName || 'party'}-statement`,
      meta: [
        { label: 'Period', value: dateRange(this.from(), this.to()) },
        { label: 'Entries', value: String(this.statement().length) },
      ],
      parties: [{ heading: isCustomer ? 'Customer' : 'Supplier', lines: [selectedName || '—'] }],
      section: {
        columns: [
          { key: 'Date', align: 'left' },
          { key: 'Document', align: 'left' },
          { key: 'Particulars', align: 'left' },
          { key: 'Debit', align: 'right' },
          { key: 'Credit', align: 'right' },
          { key: 'Balance', align: 'right' },
        ],
        rows: this.statementRows(),
        totals: { Debit: this.totalDebit(), Credit: this.totalCredit() },
        emptyMessage: 'No movements in this period.',
      },
      totals: [
        { label: 'Total debit', value: currency(this.totalDebit()) },
        { label: 'Total credit', value: currency(this.totalCredit()) },
        { label: 'Closing balance', value: currency(closing), strong: true },
      ],
      note: isCustomer ? 'Please quote the document number when settling any of the above.' : undefined,
      signatures: ['Prepared by', 'Verified by'],
    });
  }

  /** A statement when one party is selected, the balance list otherwise. */
  protected printPdf(): void {
    if (this.partyId()) return this.printStatement();
    const isCustomer = this.isCustomer();
    const filtered = this.filteredBalances();
    print.report({
      title: isCustomer ? 'Customer balances' : 'Supplier balances',
      subtitle: dateRange(this.from(), this.to()),
      filename: isCustomer ? 'customer-balances' : 'supplier-balances',
      filters: [{ label: 'Search', value: this.search() || 'All parties' }],
      summary: [
        { label: isCustomer ? 'Total receivable' : 'Total payable', value: currency(this.outstanding()) },
        { label: 'Parties listed', value: String(filtered.length) },
        { label: 'Carrying a balance', value: String(this.withBalance()) },
      ],
      sections: [
        {
          rows: this.balanceRows(),
          totals: {
            Opening: sum(filtered, (row) => row.opening),
            Debit: sum(filtered, (row) => row.debit),
            Credit: sum(filtered, (row) => row.credit),
            Balance: sum(filtered, (row) => row.balance),
          },
          emptyMessage: 'No parties match this search.',
        },
      ],
    });
  }
}
