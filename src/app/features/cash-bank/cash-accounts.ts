import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, prettyDate, sum, today } from '@/lib/format';
import { liveRefresh } from '@/lib/live-refresh';
import { lookups } from '@/lib/lookups';
import type { CashAccount, CashBookRow, PaymentMode } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import type { IconName } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

export interface CashAccountConfig {
  mode: PaymentMode;
  title: string;
  singular: string;
  subtitle: string;
  icon: IconName;
}

interface AccountRow extends CashAccount {
  inflow: number;
  outflow: number;
  balance: number;
}

const COLUMNS: Column<AccountRow>[] = [
  { key: 'name', header: 'Account', value: (row) => row.name, kind: 'strong' },
  { key: 'openingDate', header: 'Opened', value: (row) => row.openingDate, kind: 'date', hideOnMobile: true },
  { key: 'openingBalance', header: 'Opening', value: (row) => row.openingBalance, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'inflow', header: 'In', value: (row) => row.inflow, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'outflow', header: 'Out', value: (row) => row.outflow, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'balance', header: 'Balance', value: (row) => row.balance, kind: 'money', align: 'right' },
];

/** One screen for both account registers — cash in hand and cash at bank. */
@Component({
  selector: 'app-cash-accounts',
  imports: [UiButton, UiModal, UiNumberInput, UiField, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header [icon]="config().icon" [title]="config().title" [subtitle]="config().subtitle">
        <ui-button variant="outline" icon="download" (pressed)="exportCsv()">Export CSV</ui-button>
        <ui-button variant="outline" icon="printer" (pressed)="printReport()">Print / PDF</ui-button>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New {{ config().singular }}</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-4">
        <ui-stat label="Accounts" [value]="rows().length" format="integer" [icon]="config().icon" [series]="1" />
        <ui-stat label="Opening total" [value]="openingTotal()" prefix="৳" icon="database" [series]="6" />
        <ui-stat label="Money in" [value]="inflowTotal()" prefix="৳" icon="arrowDownRight" [series]="3" />
        <ui-stat label="Balance now" [value]="balanceTotal()" prefix="৳" icon="wallet" [series]="1" />
      </div>

      <ui-table
        [rows]="rows()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [emptyTitle]="'No ' + config().title.toLowerCase()"
        [emptyMessage]="'Create the first ' + config().singular + ' to start posting to it.'"
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit account" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete account" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="sm"
        [heading]="(editing() ? 'Edit ' : 'New ') + config().singular"
        subheading="The opening balance seeds the cash book; movements come from documents."
      >
        <div class="space-y-4">
          <ui-field label="Account name" for="ca-name" [required]="true">
            <input id="ca-name" data-autofocus type="text" class="ctl" [value]="name()" (input)="name.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Opening balance" for="ca-opening">
            <ui-number-input [negative]="true" inputId="ca-opening" [(value)]="openingBalance" />
          </ui-field>
          <ui-field label="Opening date" for="ca-date">
            <input id="ca-date" type="date" class="ctl" [value]="openingDate()" (input)="openingDate.set($any($event.target).value)" />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!name().trim()" (pressed)="save()">
            {{ editing() ? 'Save account' : 'Create account' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class CashAccountsPage {
  readonly config = input.required<CashAccountConfig>();

  protected readonly columns = COLUMNS;
  private readonly endpoint = computed(() => (this.config().mode === 'Cash' ? posApi.cashAccounts : posApi.bankAccounts));
  private readonly lookupKey = computed(() => (this.config().mode === 'Cash' ? 'cashAccounts' : 'bankAccounts'));
  protected readonly store = new ListStore<CashAccount>(() => this.endpoint().search({}));
  private readonly book = signal<CashBookRow[]>([]);
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<CashAccount | null>(null);
  protected readonly name = signal('');
  protected readonly openingBalance = signal(0);
  protected readonly openingDate = signal(today());

  protected readonly rows = computed<AccountRow[]>(() => {
    const mode = this.config().mode;
    return this.store.rows().map((account) => {
      const stats = this.book().find((row) => row.mode === mode && row.accountId === account.id);
      return {
        ...account,
        inflow: stats?.inflow ?? 0,
        outflow: stats?.outflow ?? 0,
        balance: stats?.balance ?? account.openingBalance,
      };
    });
  });
  protected readonly openingTotal = computed(() => sum(this.rows(), (row) => row.openingBalance));
  protected readonly inflowTotal = computed(() => sum(this.rows(), (row) => row.inflow));
  protected readonly balanceTotal = computed(() => sum(this.rows(), (row) => row.balance));

  constructor() {
    effect(() => {
      this.config().mode;
      untracked(() => void this.reload());
    });
    liveRefresh(() => void this.reload());
  }

  /** Both reads start together, so a background poll covers the balances as well. */
  private async reload(): Promise<void> {
    const [, balance] = await Promise.allSettled([this.store.load(), posApi.cashBalance()]);
    // A failure is surfaced by the transport.
    if (balance.status === 'fulfilled') this.book.set(balance.value ?? []);
  }

  private slug(): string {
    return this.config().title.toLowerCase().replace(/\s+/g, '-');
  }

  protected openEditor(row: CashAccount | null): void {
    this.editing.set(row);
    this.name.set(row?.name ?? '');
    this.openingBalance.set(row?.openingBalance ?? 0);
    this.openingDate.set(row?.openingDate?.slice(0, 10) ?? today());
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const payload: Partial<CashAccount> = {
      name: this.name().trim(),
      openingBalance: this.openingBalance(),
      openingDate: this.openingDate(),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) await this.endpoint().update(editing.id, payload);
      else await this.endpoint().create(payload);
      toast.success('Account saved', `${payload.name} is ready to receive postings.`);
      this.editorOpen.set(false);
      await this.reload();
      void lookups.refresh(this.lookupKey());
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: CashAccount): Promise<void> {
    if (!(await confirm.askDelete(`account “${row.name}”`))) return;
    try {
      await this.endpoint().remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Account deleted', `${row.name} was removed.`);
      void lookups.refresh(this.lookupKey());
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.rows().map((row) => ({
      Account: row.name,
      Opened: row.openingDate,
      Opening: row.openingBalance,
      In: row.inflow,
      Out: row.outflow,
      Balance: row.balance,
    }));
  }

  protected exportCsv(): void {
    downloadCsv(this.slug(), this.reportRows());
  }

  protected printReport(): void {
    const config = this.config();
    const rows = this.rows();
    print.report({
      title: config.title,
      subtitle: `As at ${prettyDate(today())}`,
      filename: this.slug(),
      summary: [
        { label: 'Accounts', value: String(rows.length) },
        { label: 'Opening total', value: currency(this.openingTotal()) },
        { label: 'Money in', value: currency(this.inflowTotal()) },
        { label: 'Balance now', value: currency(this.balanceTotal()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Opening: this.openingTotal(),
            In: this.inflowTotal(),
            Out: sum(rows, (row) => row.outflow),
            Balance: this.balanceTotal(),
          },
          emptyMessage: `No ${config.title.toLowerCase()} yet.`,
        },
      ],
    });
  }
}
