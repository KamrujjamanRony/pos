import { Component, computed, signal } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, sum, today } from '@/lib/format';
import { lookup, lookups } from '@/lib/lookups';
import type { Customer, CustomerOpening, OpeningType } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

const COLUMNS: Column<CustomerOpening>[] = [
  { key: 'customerName', header: 'Customer', value: (row) => row.customerName ?? '—', kind: 'strong', sub: (row) => row.remarks },
  { key: 'openingDate', header: 'As on', value: (row) => row.openingDate, kind: 'date' },
  {
    key: 'openingType',
    header: 'Direction',
    value: (row) => (row.openingType === 'Dr' ? 'Receivable' : 'Credit'),
    kind: 'badge',
    tone: (row) => (row.openingType === 'Dr' ? 'warn' : 'info'),
    hideOnMobile: true,
  },
  { key: 'amount', header: 'Amount', value: (row) => row.amount, kind: 'money', align: 'right' },
];

@Component({
  selector: 'app-customer-openings',
  imports: [UiButton, UiCombobox, UiFilterBar, UiModal, UiNumberInput, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="database"
        title="Customer opening balances"
        subtitle="What each customer owed before the first invoice in this system."
      >
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">Add opening</ui-button>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-3">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find an opening"
        placeholder="Customer name or remarks…"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No opening balances"
        emptyMessage="Add what customers carried over from the previous book."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit opening" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete opening" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit opening balance' : 'Add opening balance'"
        subheading="Dr means the customer owes you; Cr means they are in credit."
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <ui-field label="Customer" for="co-customer" [required]="true">
            <ui-combobox
              inputId="co-customer"
              [options]="customers()"
              [labelOf]="customerLabel"
              [keyOf]="idOf"
              [subOf]="customerSub"
              [(value)]="customerId"
              placeholder="Choose a customer"
            />
          </ui-field>
          <ui-field label="Opening date" for="co-date" [required]="true">
            <input id="co-date" type="date" class="ctl" [value]="openingDate()" (input)="openingDate.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Direction" for="co-type" [required]="true">
            <select id="co-type" class="ctl" [value]="openingType()" (change)="openingType.set($any($event.target).value)">
              <option value="Dr">Dr — customer owes us</option>
              <option value="Cr">Cr — we owe the customer</option>
            </select>
          </ui-field>
          <ui-field label="Amount" for="co-amount" [required]="true">
            <ui-number-input inputId="co-amount" [(value)]="amount" />
          </ui-field>
          <ui-field label="Remarks" for="co-remarks" class="sm:col-span-2">
            <input id="co-remarks" type="text" class="ctl" [value]="remarks()" (input)="remarks.set($any($event.target).value)" />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!customerId()" (pressed)="save()">
            {{ editing() ? 'Save opening' : 'Add opening' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class CustomerOpeningsPage {
  protected readonly columns = COLUMNS;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly customerLabel = (row: Customer) => row.customerName;
  protected readonly customerSub = (row: Customer) => row.contactNumber;
  protected readonly customers = lookup('customers');
  protected readonly store = new ListStore<CustomerOpening>(() => posApi.customerOpenings.search({}));

  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<CustomerOpening | null>(null);
  protected readonly customerId = signal<number | string | null>(null);
  protected readonly openingDate = signal(today());
  protected readonly openingType = signal<OpeningType>('Dr');
  protected readonly amount = signal(0);
  protected readonly remarks = signal('Carried over');

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? `${row.customerName} ${row.remarks}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Opening rows', value: String(filtered.length) },
      {
        label: 'Opening receivable',
        value: currency(
          sum(
            filtered.filter((row) => row.openingType === 'Dr'),
            (row) => row.amount,
          ),
        ),
      },
      {
        label: 'Opening credit',
        value: currency(
          sum(
            filtered.filter((row) => row.openingType === 'Cr'),
            (row) => row.amount,
          ),
        ),
      },
    ];
  });

  constructor() {
    void lookups.ensure();
    this.load();
  }

  protected load(): void {
    void this.store.load();
  }

  protected openEditor(row: CustomerOpening | null): void {
    this.editing.set(row);
    this.customerId.set(row?.customerId ?? null);
    this.openingDate.set(row?.openingDate?.slice(0, 10) ?? today());
    this.openingType.set(row?.openingType ?? 'Dr');
    this.amount.set(row?.amount ?? 0);
    this.remarks.set(row ? (row.remarks ?? '') : 'Carried over');
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const payload: Partial<CustomerOpening> = {
      customerId: Number(this.customerId()),
      openingDate: this.openingDate(),
      openingType: this.openingType(),
      amount: this.amount(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) await posApi.customerOpenings.update(editing.id, payload);
      else await posApi.customerOpenings.create(payload);
      toast.success('Opening saved', 'The customer ledger has been rebased.');
      this.editorOpen.set(false);
      this.load();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: CustomerOpening): Promise<void> {
    if (!(await confirm.askDelete(`opening for ${row.customerName}`))) return;
    try {
      await posApi.customerOpenings.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Opening deleted', 'The customer ledger has been rebased.');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Customer: row.customerName,
      Date: row.openingDate,
      Direction: row.openingType,
      Amount: row.amount,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('customer-openings', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Customer opening balances',
      subtitle: 'What each customer carried over from the previous book',
      filename: 'customer-openings',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: { Amount: sum(this.filtered(), (row) => row.amount) },
          emptyMessage: 'No opening balances recorded.',
        },
      ],
    });
  }
}
