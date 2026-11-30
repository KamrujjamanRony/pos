import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, sum, today } from '@/lib/format';
import { lookups } from '@/lib/lookups';
import type { OpeningType, PartyBalanceRow, Supplier } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';

interface SupplierRow extends Supplier {
  balance: number;
}

interface SupplierDraft {
  supplierName: string;
  mobileNumber: string;
  address: string;
  openingBalance: number;
  openingType: OpeningType;
  openingDate: string;
}

const COLUMNS: Column<SupplierRow>[] = [
  { key: 'supplierName', header: 'Supplier', value: (row) => row.supplierName, kind: 'strong', sub: (row) => row.address },
  { key: 'mobileNumber', header: 'Mobile', value: (row) => row.mobileNumber, hideOnMobile: true },
  { key: 'openingBalance', header: 'Opening', value: (row) => row.openingBalance, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'balance', header: 'Payable now', value: (row) => row.balance, kind: 'money', align: 'right' },
  {
    key: 'state',
    header: 'State',
    value: (row) => (row.balance > 0.5 ? 'Owed' : row.balance < -0.5 ? 'Advance paid' : 'Clear'),
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.balance > 0.5 ? 'warn' : row.balance < -0.5 ? 'info' : 'pos'),
  },
];

@Component({
  selector: 'app-suppliers',
  imports: [RouterLink, UiButton, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiField, UiPageHeader, UiStat, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="inbox" title="Supplier registration" subtitle="Who you buy from, and what is still payable to them.">
        <a [class]="outlineLink" routerLink="/finance/supplier-ledger">
          <ui-icon name="list" [size]="16" />
          Ledger
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New supplier</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Suppliers" [value]="rows().length" format="integer" icon="inbox" [series]="1" />
        <ui-stat label="Total payable" [value]="payable()" prefix="৳" icon="wallet" [series]="2" [upIsGood]="false" />
        <ui-stat label="Opening balances" [value]="openingTotal()" prefix="৳" icon="database" [series]="6" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a supplier"
        placeholder="Name, mobile number, address…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No suppliers match"
        emptyMessage="Adjust the search, or register the first supplier."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <a
            [class]="ghostIcon"
            routerLink="/finance/supplier-ledger"
            [queryParams]="{ partyId: row.id }"
            aria-label="Open ledger"
          >
            <ui-icon name="list" [size]="16" />
          </a>
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit supplier" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete supplier" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit supplier' : 'Register supplier'"
        subheading="The opening balance is captured here, on the registration itself."
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <ui-field label="Supplier name" for="s-name" [required]="true">
            <input id="s-name" data-autofocus type="text" class="ctl" [value]="draft().supplierName" (input)="set('supplierName', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Mobile number" for="s-mobile" [required]="true">
            <input id="s-mobile" type="tel" class="ctl" [value]="draft().mobileNumber" (input)="set('mobileNumber', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Opening balance" for="s-opening">
            <ui-number-input inputId="s-opening" [value]="draft().openingBalance" (valueChange)="set('openingBalance', $event)" />
          </ui-field>
          <ui-field label="Direction" for="s-type" hint="Cr is the normal direction — we owe the supplier.">
            <select id="s-type" class="ctl" [value]="draft().openingType" (change)="set('openingType', $any($event.target).value)">
              <option value="Cr">Cr — we owe the supplier</option>
              <option value="Dr">Dr — supplier owes us</option>
            </select>
          </ui-field>
          <ui-field label="Opening date" for="s-date">
            <input id="s-date" type="date" class="ctl" [value]="draft().openingDate" (input)="set('openingDate', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Address" for="s-address">
            <input id="s-address" type="text" class="ctl" [value]="draft().address" (input)="set('address', $any($event.target).value)" />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button
            variant="primary"
            icon="save"
            [loading]="saving()"
            [disabled]="!draft().supplierName.trim() || !draft().mobileNumber.trim()"
            (pressed)="save()"
          >
            {{ editing() ? 'Save supplier' : 'Register supplier' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class SuppliersPage {
  protected readonly columns = COLUMNS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly ghostIcon = buttonClass('ghost', 'icon');
  protected readonly store = new ListStore<Supplier>(() => posApi.suppliers.search({}));
  private readonly balances = signal<PartyBalanceRow[]>([]);
  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<Supplier | null>(null);
  protected readonly draft = signal<SupplierDraft>({
    supplierName: '',
    mobileNumber: '',
    address: '',
    openingBalance: 0,
    openingType: 'Cr',
    openingDate: '',
  });

  protected readonly rows = computed<SupplierRow[]>(() =>
    this.store.rows().map((supplier) => ({
      ...supplier,
      balance: this.balances().find((row) => row.partyId === supplier.id)?.balance ?? 0,
    })),
  );
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.rows().filter((row) =>
      needle ? `${row.supplierName} ${row.mobileNumber} ${row.address}`.toLowerCase().includes(needle) : true,
    );
  });
  protected readonly payable = computed(() =>
    sum(
      this.rows().filter((row) => row.balance > 0),
      (row) => row.balance,
    ),
  );
  protected readonly openingTotal = computed(() => sum(this.rows(), (row) => row.openingBalance));

  constructor() {
    void this.reload();
  }

  /** Both reads start together, so a background poll covers the balances as well. */
  protected async reload(): Promise<void> {
    const [, balance] = await Promise.allSettled([this.store.load(), posApi.supplierBalances()]);
    // A failure is surfaced by the transport.
    if (balance.status === 'fulfilled') this.balances.set(balance.value);
  }

  protected set<K extends keyof SupplierDraft>(key: K, value: SupplierDraft[K]): void {
    this.draft.update((current) => ({ ...current, [key]: value }));
  }

  protected openEditor(row: Supplier | null): void {
    this.editing.set(row);
    this.draft.set({
      supplierName: row?.supplierName ?? '',
      mobileNumber: row?.mobileNumber ?? '',
      address: row?.address ?? '',
      openingBalance: row?.openingBalance ?? 0,
      openingType: row?.openingType ?? 'Cr',
      openingDate: row?.openingDate?.slice(0, 10) ?? today(),
    });
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const draft = this.draft();
    const payload: Partial<Supplier> = { ...draft, supplierName: draft.supplierName.trim(), postBy: currentUserName() };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.suppliers.update(editing.id, payload);
        toast.success('Supplier saved', `${payload.supplierName} was updated.`);
      } else {
        await posApi.suppliers.create(payload);
        toast.success('Supplier registered', `${payload.supplierName} is ready to receive from.`);
      }
      this.editorOpen.set(false);
      await this.reload();
      void lookups.refresh('suppliers');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: Supplier): Promise<void> {
    if (!(await confirm.askDelete(`supplier “${row.supplierName}”`))) return;
    try {
      await posApi.suppliers.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Supplier deleted', `${row.supplierName} was removed.`);
      void lookups.refresh('suppliers');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Supplier: row.supplierName,
      Mobile: row.mobileNumber,
      Address: row.address,
      'Opening balance': row.openingBalance,
      Direction: row.openingType,
      'Payable now': row.balance,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('suppliers', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Suppliers',
      subtitle: `${filtered.length} of ${this.rows().length} registered`,
      filename: 'suppliers',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [
        { label: 'Suppliers', value: String(filtered.length) },
        { label: 'Total payable', value: currency(this.payable()) },
        { label: 'Opening balances', value: currency(this.openingTotal()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            'Opening balance': sum(filtered, (row) => row.openingBalance),
            'Payable now': sum(filtered, (row) => row.balance),
          },
          emptyMessage: 'No suppliers match this search.',
        },
      ],
    });
  }
}
