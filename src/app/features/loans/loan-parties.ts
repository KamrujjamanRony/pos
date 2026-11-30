import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, sum } from '@/lib/format';
import { isBackgroundRefresh } from '@/lib/live-refresh';
import { toLoanBalanceRows } from '@/lib/loan';
import { lookups } from '@/lib/lookups';
import type { LoanBalanceRow, LoanParty } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

interface PartyRow extends LoanParty {
  payable: number;
  receivable: number;
}

interface PartyDraft {
  name: string;
  contactNumber: string;
  address: string;
  remarks: string;
}

const EMPTY: PartyDraft = { name: '', contactNumber: '', address: '', remarks: '' };

const COLUMNS: Column<PartyRow>[] = [
  { key: 'name', header: 'Party', value: (row) => row.name, kind: 'strong', sub: (row) => [row.address, row.remarks].filter(Boolean).join(' · ') },
  { key: 'contactNumber', header: 'Contact', value: (row) => row.contactNumber || '—', hideOnMobile: true },
  { key: 'payable', header: 'We owe', value: (row) => row.payable, kind: 'money', align: 'right' },
  { key: 'receivable', header: 'They owe', value: (row) => row.receivable, kind: 'money', align: 'right' },
  {
    key: 'state',
    header: 'State',
    value: (row) =>
      row.payable > 0.5 && row.receivable > 0.5
        ? 'Both ways'
        : row.payable > 0.5
          ? 'We owe'
          : row.receivable > 0.5
            ? 'They owe'
            : 'Settled',
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.payable > 0.5 ? 'warn' : row.receivable > 0.5 ? 'info' : 'pos'),
  },
];

/** The lenders and borrowers loan vouchers are raised against. */
@Component({
  selector: 'app-loan-parties',
  imports: [RouterLink, UiButton, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="building" title="Loan parties" subtitle="Banks, lenders and borrowers that loan vouchers are raised against.">
        <a [class]="outlineLink" routerLink="/loans/balance">
          <ui-icon name="pie" [size]="16" />
          Balances
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New party</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Parties" [value]="rows().length" format="integer" icon="building" [series]="1" />
        <ui-stat label="We owe (loans taken)" [value]="payable()" prefix="৳" icon="arrowDownRight" [series]="2" [upIsGood]="false" />
        <ui-stat label="They owe (loans given)" [value]="receivable()" prefix="৳" icon="arrowUpRight" [series]="3" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a party"
        placeholder="Name, contact, address…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No loan parties yet"
        emptyMessage="Add the bank or person you borrow from or lend to, then raise vouchers against them."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <a
            [class]="iconLink"
            routerLink="/loans/ledger"
            [queryParams]="{ partyId: row.id }"
            [attr.aria-label]="'Open ' + row.name + '\\'s loan ledger'"
            title="Ledger"
          >
            <ui-icon name="list" [size]="16" />
          </a>
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + row.name" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + row.name" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit loan party' : 'New loan party'"
        subheading="Names must be unique. A party used on a voucher cannot be deleted."
      >
        <form class="grid gap-4 sm:grid-cols-2" (submit)="save($event)">
          <ui-field label="Name" for="lp-name" [required]="true" [error]="nameError()">
            <input
              id="lp-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="draft().name"
              [attr.aria-invalid]="nameError() ? true : null"
              placeholder="e.g. City Bank Ltd"
              (input)="set('name', $any($event.target).value)"
              (blur)="touched.set(true)"
            />
          </ui-field>
          <ui-field label="Contact number" for="lp-contact">
            <input id="lp-contact" type="tel" class="ctl" [value]="draft().contactNumber" (input)="set('contactNumber', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Address" for="lp-address" class="sm:col-span-2">
            <input id="lp-address" type="text" class="ctl" [value]="draft().address" (input)="set('address', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Remarks" for="lp-remarks" class="sm:col-span-2" hint="Facility type, sanction reference, interest terms…">
            <input id="lp-remarks" type="text" class="ctl" [value]="draft().remarks" (input)="set('remarks', $any($event.target).value)" />
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" (pressed)="save()">
            {{ editing() ? 'Save party' : 'Add party' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class LoanPartiesPage {
  protected readonly columns = COLUMNS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly store = new ListStore<LoanParty>(() => posApi.loanParties.search({}));
  private readonly balances = signal<LoanBalanceRow[]>([]);
  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<LoanParty | null>(null);
  protected readonly draft = signal<PartyDraft>(EMPTY);
  protected readonly touched = signal(false);

  protected readonly rows = computed<PartyRow[]>(() =>
    this.store.rows().map((party) => {
      const balance = this.balances().find((row) => row.loanPartyId === party.id);
      return { ...party, payable: balance?.payable ?? 0, receivable: balance?.receivable ?? 0 };
    }),
  );
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.rows().filter((row) =>
      needle ? `${row.name} ${row.contactNumber} ${row.address} ${row.remarks}`.toLowerCase().includes(needle) : true,
    );
  });
  protected readonly payable = computed(() => sum(this.rows(), (row) => Math.max(0, row.payable)));
  protected readonly receivable = computed(() => sum(this.rows(), (row) => Math.max(0, row.receivable)));
  private readonly duplicate = computed(() =>
    this.rows().some(
      (row) => row.id !== this.editing()?.id && row.name.trim().toLowerCase() === this.draft().name.trim().toLowerCase(),
    ),
  );
  protected readonly nameError = computed(() =>
    this.touched() && !this.draft().name.trim() ? 'A name is required.' : this.duplicate() ? 'Another party already has this name.' : '',
  );

  constructor() {
    void this.reload();
  }

  /** Both reads start together, so a background poll covers the balances as well. */
  protected async reload(): Promise<void> {
    const quiet = isBackgroundRefresh();
    const [, balance] = await Promise.allSettled([this.store.load(), posApi.loanBalance({})]);
    if (balance.status === 'fulfilled') this.balances.set(toLoanBalanceRows(balance.value));
    else if (!quiet) this.balances.set([]);
  }

  protected set<K extends keyof PartyDraft>(key: K, value: PartyDraft[K]): void {
    this.draft.update((current) => ({ ...current, [key]: value }));
  }

  protected openEditor(row: LoanParty | null): void {
    this.editing.set(row);
    this.touched.set(false);
    this.draft.set(
      row ? { name: row.name, contactNumber: row.contactNumber ?? '', address: row.address ?? '', remarks: row.remarks ?? '' } : EMPTY,
    );
    this.editorOpen.set(true);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    const draft = this.draft();
    if (!draft.name.trim() || this.duplicate()) return;
    this.saving.set(true);
    const payload = { ...draft, name: draft.name.trim(), postBy: currentUserName() };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.loanParties.update(editing.id, payload);
        toast.success('Party saved', `${payload.name} was updated.`);
      } else {
        await posApi.loanParties.create(payload);
        toast.success('Party added', `${payload.name} can now take or give loans.`);
      }
      this.editorOpen.set(false);
      await this.reload();
      void lookups.refresh('loanParties');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: PartyRow): Promise<void> {
    if (!(await confirm.askDelete(`loan party “${row.name}”`))) return;
    try {
      await posApi.loanParties.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Party deleted', `${row.name} was removed.`);
      void lookups.refresh('loanParties');
    } catch {
      // A party on any voucher cannot be deleted; the API says so and the toast shows it.
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Party: row.name,
      Contact: row.contactNumber,
      Address: row.address,
      'We owe': row.payable,
      'They owe': row.receivable,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('loan-parties', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Loan parties',
      subtitle: `${filtered.length} of ${this.rows().length} parties`,
      filename: 'loan-parties',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [
        { label: 'Parties', value: String(filtered.length) },
        { label: 'We owe', value: currency(this.payable()) },
        { label: 'They owe', value: currency(this.receivable()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { 'We owe': sum(filtered, (row) => row.payable), 'They owe': sum(filtered, (row) => row.receivable) },
          emptyMessage: 'No loan parties match this search.',
        },
      ],
    });
  }
}
