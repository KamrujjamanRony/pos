import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { addDays, currency, dateRange, downloadCsv, money, prettyDate, startOfMonth, sum, today } from '@/lib/format';
import { isBackgroundRefresh, liveRefresh } from '@/lib/live-refresh';
import { loanType, toLoanLedger } from '@/lib/loan';
import { lookup, lookups } from '@/lib/lookups';
import type { LoanLedger, LoanLedgerRow, LoanParty } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiIcon } from '@/ui/icon';
import { BADGE_TONES, UiCard, UiEmpty, UiField, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';

const TH = 'px-4 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** One party's statement: opening balances, every voucher with running balances, closing balances. */
@Component({
  selector: 'app-loan-ledger',
  imports: [RouterLink, UiButton, UiCombobox, UiIcon, UiCard, UiEmpty, UiField, UiPageHeader, UiSkeleton, UiStat],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="list" title="Loan ledger" subtitle="One party’s loan statement, with running balances after every voucher.">
        <a [class]="outlineLink" routerLink="/loans/balance">
          <ui-icon name="pie" [size]="16" />
          All balances
        </a>
      </ui-page-header>

      <ui-card heading="Statement for" icon="building">
        <div class="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]">
          <ui-field label="Loan party" for="ll-party">
            <ui-combobox
              inputId="ll-party"
              [options]="parties()"
              [labelOf]="partyLabel"
              [keyOf]="idOf"
              [subOf]="partySub"
              [(value)]="partyId"
              [clearable]="false"
              placeholder="Choose a party"
            />
          </ui-field>
          <ui-field label="From" for="ll-from">
            <input id="ll-from" type="date" class="ctl" [value]="from()" (input)="from.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="To" for="ll-to">
            <input id="ll-to" type="date" class="ctl" [value]="to()" (input)="to.set($any($event.target).value)" />
          </ui-field>
          <div class="flex gap-2">
            <ui-button variant="outline" size="icon" icon="refresh" ariaLabel="Refresh" [disabled]="partyId() === null" (pressed)="load()" />
            <ui-button variant="outline" size="icon" icon="download" ariaLabel="Export to CSV" [disabled]="!ledger()" (pressed)="exportCsv()" />
            <ui-button variant="primary" icon="printer" [disabled]="!ledger()" (pressed)="printStatement()">Print</ui-button>
          </div>
        </div>
      </ui-card>

      @if (partyId() === null) {
        <div class="surface-card">
          <ui-empty title="Pick a loan party" message="Their statement for the period appears here, opening to closing." icon="building" />
        </div>
      } @else {
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ui-stat label="Opening — we owe" [value]="ledger()?.openingPayable ?? 0" prefix="৳" icon="database" [series]="6" />
          <ui-stat label="Opening — they owe" [value]="ledger()?.openingReceivable ?? 0" prefix="৳" icon="database" [series]="1" />
          <ui-stat label="Closing — we owe" [value]="ledger()?.closingPayable ?? 0" prefix="৳" icon="arrowDownRight" [series]="2" [upIsGood]="false" />
          <ui-stat label="Closing — they owe" [value]="ledger()?.closingReceivable ?? 0" prefix="৳" icon="arrowUpRight" [series]="3" />
        </div>

        <ui-card
          [heading]="name() ? name() + ' — statement' : 'Statement'"
          [subheading]="prettyDate(from()) + ' to ' + prettyDate(to())"
          icon="file"
          [padded]="false"
        >
          @if (loading()) {
            <div class="p-4">
              <ui-skeleton [count]="6" [height]="38" />
            </div>
          } @else if (ledger(); as statement) {
            <div class="relative overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead>
                  <tr class="border-b border-line bg-surface-2/60">
                    <th [class]="th">Date</th>
                    <th [class]="th">Voucher</th>
                    <th [class]="th">Particulars</th>
                    <th [class]="th + ' text-right'">Money in</th>
                    <th [class]="th + ' text-right'">Money out</th>
                    <th [class]="th + ' text-right'">We owe</th>
                    <th [class]="th + ' text-right'">They owe</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="border-b border-line/70 bg-surface-2/30">
                    <td class="px-4 py-2 whitespace-nowrap text-muted">{{ prettyDate(from()) }}</td>
                    <td class="px-4 py-2"></td>
                    <td class="px-4 py-2 font-medium text-ink">Opening balance</td>
                    <td class="px-4 py-2"></td>
                    <td class="px-4 py-2"></td>
                    <td class="num px-4 py-2 text-right font-medium">{{ money(statement.openingPayable) }}</td>
                    <td class="num px-4 py-2 text-right font-medium">{{ money(statement.openingReceivable) }}</td>
                  </tr>
                  @for (row of rows(); track row.voucherNo + '-' + i; let i = $index) {
                    @let meta = loanType(row.loanType);
                    <tr class="stagger border-b border-line/70 last:border-0 hover:bg-surface-2/50" [style.--i]="i < 30 ? i : 30">
                      <td class="px-4 py-2 whitespace-nowrap text-muted">{{ prettyDate(row.date) }}</td>
                      <td class="px-4 py-2 font-mono text-[12.5px] text-brand-text">{{ row.voucherNo }}</td>
                      <td class="px-4 py-2">
                        <span [class]="'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ' + badgeTones[meta.tone]">{{
                          meta.label
                        }}</span>
                        @if (row.referenceNo || row.remarks || row.accountName) {
                          <span class="mt-0.5 block text-[12px] text-faint">{{ detailOf(row) }}</span>
                        }
                      </td>
                      <td class="num px-4 py-2 text-right text-pos">{{ meta.direction === 'In' ? money(row.amount) : '' }}</td>
                      <td class="num px-4 py-2 text-right text-neg">{{ meta.direction === 'Out' ? money(row.amount) : '' }}</td>
                      <td class="num px-4 py-2 text-right font-medium text-ink">{{ money(row.payableBalance) }}</td>
                      <td class="num px-4 py-2 text-right font-medium text-ink">{{ money(row.receivableBalance) }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr class="border-t-2 border-line bg-surface-2/60 font-semibold">
                    <td class="px-4 py-2.5" colspan="3">
                      Closing balance · {{ rows().length }} voucher{{ rows().length === 1 ? '' : 's' }}
                    </td>
                    <td class="num px-4 py-2.5 text-right">{{ money(totalOf('Taken') + totalOf('Collect')) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(totalOf('Repay') + totalOf('Given')) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(statement.closingPayable) }}</td>
                    <td class="num px-4 py-2.5 text-right">{{ money(statement.closingReceivable) }}</td>
                  </tr>
                </tfoot>
              </table>
              @if (!rows().length) {
                <p class="px-4 py-6 text-center text-[13px] text-faint">No vouchers in this period — the balances carry straight through.</p>
              }
            </div>
          } @else {
            <ui-empty title="Could not load the statement" message="Check the dates and try again." icon="alert" />
          }
        </ui-card>
      }
    </div>
  `,
})
export class LoanLedgerPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly th = TH;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly badgeTones = BADGE_TONES;
  protected readonly money = money;
  protected readonly prettyDate = prettyDate;
  protected readonly loanType = loanType;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly partyLabel = (row: LoanParty) => row.name;
  protected readonly partySub = (row: LoanParty) => row.contactNumber;

  protected readonly parties = lookup('loanParties');
  protected readonly partyId = signal<number | string | null>(Number(this.route.snapshot.queryParamMap.get('partyId')) || null);
  protected readonly from = signal(startOfMonth(new Date(addDays(today(), -90))));
  protected readonly to = signal(today());
  protected readonly ledger = signal<LoanLedger | null>(null);
  protected readonly loading = signal(false);

  private readonly party = computed(() => this.parties().find((row) => row.id === Number(this.partyId())));
  protected readonly name = computed(() => this.ledger()?.loanPartyName || this.party()?.name || '');
  protected readonly rows = computed(() => this.ledger()?.rows ?? []);

  /** A slow statement for an earlier party, range or poll must not overwrite a newer one. */
  private latestLoad = 0;

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.partyId();
      this.from();
      this.to();
      untracked(() => void this.load());
    });
    liveRefresh(() => void this.load());
  }

  protected async load(): Promise<void> {
    const call = ++this.latestLoad;
    const partyId = this.partyId();
    if (partyId === null) {
      this.loading.set(false);
      this.ledger.set(null);
      return;
    }
    const quiet = isBackgroundRefresh();
    if (!quiet) this.loading.set(true);
    try {
      const body = await posApi.loanLedger({ loanPartyId: Number(partyId), fromDate: this.from(), toDate: this.to() });
      if (call === this.latestLoad) this.ledger.set(toLoanLedger(body, { loanPartyId: Number(partyId), loanPartyName: '' }));
    } catch {
      if (!quiet && call === this.latestLoad) this.ledger.set(null);
    } finally {
      if (call === this.latestLoad) this.loading.set(false);
    }
  }

  protected totalOf(type: string): number {
    return sum(
      this.rows().filter((row) => row.loanType === type),
      (row) => row.amount,
    );
  }

  protected detailOf(row: LoanLedgerRow): string {
    return [row.mode && row.accountName ? `${row.mode} · ${row.accountName}` : row.mode, row.referenceNo, row.remarks]
      .filter(Boolean)
      .join(' · ');
  }

  private statementRows() {
    const ledger = this.ledger();
    return [
      {
        Date: this.from(),
        Voucher: '',
        Particulars: 'Opening balance',
        'Money in': '',
        'Money out': '',
        'We owe': ledger?.openingPayable ?? 0,
        'They owe': ledger?.openingReceivable ?? 0,
      },
      ...this.rows().map((row) => {
        const meta = loanType(row.loanType);
        return {
          Date: row.date,
          Voucher: row.voucherNo,
          Particulars: [meta.label, row.referenceNo, row.remarks].filter(Boolean).join(' · '),
          'Money in': meta.direction === 'In' ? row.amount : '',
          'Money out': meta.direction === 'Out' ? row.amount : '',
          'We owe': row.payableBalance,
          'They owe': row.receivableBalance,
        };
      }),
    ];
  }

  protected exportCsv(): void {
    downloadCsv(`${this.name() || 'party'}-loan-statement`, this.statementRows());
  }

  protected printStatement(): void {
    const ledger = this.ledger();
    if (!ledger) return;
    const name = this.name();
    const party = this.party();
    print.document({
      title: 'Loan statement',
      documentNo: name || '—',
      status: ledger.closingPayable > 0.5 || ledger.closingReceivable > 0.5 ? 'Outstanding' : 'Settled',
      filename: `${name || 'party'}-loan-statement`,
      meta: [
        { label: 'Period', value: dateRange(this.from(), this.to()) },
        { label: 'Vouchers', value: String(this.rows().length) },
      ],
      parties: [
        { heading: 'Party', lines: [name, party?.contactNumber, party?.address] },
        {
          heading: 'Closing position',
          lines: [`We owe ${currency(ledger.closingPayable)}`, `They owe ${currency(ledger.closingReceivable)}`],
        },
      ],
      section: {
        columns: [
          { key: 'Date', align: 'left' },
          { key: 'Voucher', align: 'left' },
          { key: 'Particulars', align: 'left' },
          { key: 'Money in', align: 'right' },
          { key: 'Money out', align: 'right' },
          { key: 'We owe', align: 'right' },
          { key: 'They owe', align: 'right' },
        ],
        rows: this.statementRows(),
        emptyMessage: 'No vouchers in this period.',
      },
      totals: [
        { label: 'Taken', value: currency(this.totalOf('Taken')) },
        { label: 'Repaid', value: currency(this.totalOf('Repay')) },
        { label: 'Given', value: currency(this.totalOf('Given')) },
        { label: 'Collected', value: currency(this.totalOf('Collect')) },
        { label: 'Closing — we owe', value: currency(ledger.closingPayable), strong: true },
        { label: 'Closing — they owe', value: currency(ledger.closingReceivable), strong: true },
      ],
      signatures: ['Prepared by', 'Verified by'],
    });
  }
}
