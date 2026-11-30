import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, sum } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Customer, NamedEntity, PartyBalanceRow } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { UiTable, type Column } from '@/ui/table';
import { CUSTOMER_LOOKUPS, LookupManager, type LookupResource } from '../masters/lookup-manager';

interface CustomerRow extends Customer {
  balance: number;
}

type Key = number | string | null;

interface CustomerDraft {
  customerName: string;
  contactNumber: string;
  contactPerson: string;
  contactPersonMobileNo: string;
  address: string;
  areaId: Key;
  referredId: Key;
}

const EMPTY_DRAFT: CustomerDraft = {
  customerName: '',
  contactNumber: '',
  contactPerson: '',
  contactPersonMobileNo: '',
  address: '',
  areaId: null,
  referredId: null,
};

const COLUMNS: Column<CustomerRow>[] = [
  {
    key: 'customerName',
    header: 'Customer',
    value: (row) => row.customerName,
    kind: 'strong',
    sub: (row) => [row.contactPerson, row.areaName].filter(Boolean).join(' · '),
  },
  { key: 'contactNumber', header: 'Contact', value: (row) => row.contactNumber, hideOnMobile: true },
  { key: 'referredName', header: 'Referred by', value: (row) => row.referredName ?? '—', hideOnMobile: true },
  { key: 'balance', header: 'Balance', value: (row) => row.balance, kind: 'money', align: 'right' },
  {
    key: 'state',
    header: 'State',
    value: (row) => (row.balance > 0.5 ? 'Owes' : row.balance < -0.5 ? 'In credit' : 'Clear'),
    kind: 'badge',
    align: 'right',
    tone: (row) => (row.balance > 0.5 ? 'warn' : row.balance < -0.5 ? 'info' : 'pos'),
  },
];

/**
 * The customer endpoint rejects an address containing a line break, reporting
 * it as "Address is required." — so lines are joined before it is sent.
 */
const oneLine = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/,$/, ''))
    .filter(Boolean)
    .join(', ');

const toId = (value: Key) => (value === null || value === '' ? null : Number(value));

@Component({
  selector: 'app-customers',
  imports: [RouterLink, UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiStat, UiTable, LookupManager],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="users" title="Customer registration" subtitle="Hospitals, clinics and labs you invoice, with what they still owe.">
        <a [class]="outlineLink" routerLink="/finance/customer-ledger">
          <ui-icon name="list" [size]="16" />
          Ledger
        </a>
        <a [class]="outlineLink" routerLink="/customers/prices">
          <ui-icon name="percent" [size]="16" />
          Price lists
        </a>
        <ui-button variant="outline" icon="layers" (pressed)="openManager('areas')">Master lists</ui-button>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New customer</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Customers" [value]="rows().length" format="integer" icon="users" [series]="1" />
        <ui-stat label="Total receivable" [value]="receivable()" prefix="৳" icon="wallet" [series]="2" [upIsGood]="false" />
        <ui-stat label="Carrying a balance" [value]="withBalance()" format="integer" icon="alert" [series]="4" [upIsGood]="false" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a customer"
        placeholder="Name, contact number, address…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-44">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="cust-area">Area</label>
          <select id="cust-area" class="ctl" [value]="areaFilter()" (change)="areaFilter.set($any($event.target).value)">
            <option value="">All areas</option>
            @for (area of state().areas; track area.id) {
              <option [value]="area.id">{{ area.name }}</option>
            }
          </select>
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No customers match"
        emptyMessage="Adjust the search, or register the first customer."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <a [class]="iconLink" routerLink="/customers/prices" [queryParams]="{ customerId: row.id }" aria-label="Price list" title="Price list">
            <ui-icon name="percent" [size]="16" />
          </a>
          <a [class]="iconLink" routerLink="/finance/customer-ledger" [queryParams]="{ partyId: row.id }" aria-label="Open ledger" title="Ledger">
            <ui-icon name="list" [size]="16" />
          </a>
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit customer" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete customer" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit customer' : 'Register customer'"
        subheading="Areas and referral sources drive the sales reports."
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <ui-field label="Customer name" for="c-name" [required]="true">
            <input id="c-name" data-autofocus type="text" class="ctl" [value]="draft().customerName" (input)="set('customerName', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Contact number" for="c-contact" [required]="true">
            <input id="c-contact" type="tel" class="ctl" [value]="draft().contactNumber" (input)="set('contactNumber', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Contact person" for="c-person">
            <input id="c-person" type="text" class="ctl" [value]="draft().contactPerson" (input)="set('contactPerson', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Contact person mobile" for="c-person-mobile">
            <input
              id="c-person-mobile"
              type="tel"
              class="ctl"
              [value]="draft().contactPersonMobileNo"
              (input)="set('contactPersonMobileNo', $any($event.target).value)"
            />
          </ui-field>
          <ui-field label="Area" for="c-area">
            <div class="flex gap-2">
              <div class="min-w-0 flex-1">
                <ui-combobox
                  inputId="c-area"
                  [options]="state().areas"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [value]="draft().areaId"
                  (valueChange)="set('areaId', $event)"
                  placeholder="Delivery zone"
                />
              </div>
              <ui-button variant="outline" icon="plus" ariaLabel="Add or edit areas" (pressed)="openManager('areas')">Add</ui-button>
            </div>
          </ui-field>
          <ui-field label="Referred by" for="c-referred">
            <div class="flex gap-2">
              <div class="min-w-0 flex-1">
                <ui-combobox
                  inputId="c-referred"
                  [options]="state().referrals"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [value]="draft().referredId"
                  (valueChange)="set('referredId', $event)"
                  placeholder="How did they find us?"
                />
              </div>
              <ui-button variant="outline" icon="plus" ariaLabel="Add or edit referral sources" (pressed)="openManager('referrals')">
                Add
              </ui-button>
            </div>
          </ui-field>
          <ui-field
            label="Address"
            for="c-address"
            class="sm:col-span-2"
            [required]="true"
            hint="Separate lines are saved as one line, joined with commas."
          >
            <textarea
              id="c-address"
              class="ctl"
              rows="2"
              required
              [value]="draft().address"
              (input)="set('address', $any($event.target).value)"
            ></textarea>
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <!-- The API requires all three; it reports only one missing field at a time. -->
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!canSave()" (pressed)="save()">
            {{ editing() ? 'Save customer' : 'Register customer' }}
          </ui-button>
        </div>
      </ui-modal>

      <app-lookup-manager
        [(open)]="managerOpen"
        [initial]="managerResource()"
        [resources]="customerLookups"
        subheading="Area and referral source — shared by every customer."
        (created)="onCreated($event.resource, $event.entity)"
      />
    </div>
  `,
})
export class CustomersPage {
  protected readonly columns = COLUMNS;
  protected readonly customerLookups = CUSTOMER_LOOKUPS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<Customer>(() => posApi.customers.search({}));
  private readonly balances = signal<PartyBalanceRow[]>([]);
  protected readonly search = signal('');
  protected readonly areaFilter = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<Customer | null>(null);
  protected readonly draft = signal<CustomerDraft>(EMPTY_DRAFT);
  protected readonly managerOpen = signal(false);
  protected readonly managerResource = signal<LookupResource>('areas');

  protected readonly rows = computed<CustomerRow[]>(() =>
    this.store.rows().map((customer) => ({
      ...customer,
      balance: this.balances().find((row) => row.partyId === customer.id)?.balance ?? 0,
    })),
  );
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const areaFilter = this.areaFilter();
    return this.rows().filter((row) => {
      const inArea = !areaFilter || String(row.areaId) === areaFilter;
      const hit =
        !needle || `${row.customerName} ${row.contactNumber} ${row.address} ${row.contactPerson}`.toLowerCase().includes(needle);
      return inArea && hit;
    });
  });
  protected readonly receivable = computed(() =>
    sum(
      this.rows().filter((row) => row.balance > 0),
      (row) => row.balance,
    ),
  );
  protected readonly withBalance = computed(() => this.rows().filter((row) => row.balance > 0.5).length);
  protected readonly canSave = computed(() => {
    const draft = this.draft();
    return !!draft.customerName.trim() && !!draft.contactNumber.trim() && !!oneLine(draft.address);
  });

  constructor() {
    void lookups.ensure();
    void this.reload();
  }

  /** Both reads start together, so a background poll covers the balances as well. */
  protected async reload(): Promise<void> {
    const [, balance] = await Promise.allSettled([this.store.load(), posApi.customerBalances()]);
    // A failure is surfaced by the transport.
    if (balance.status === 'fulfilled') this.balances.set(balance.value);
  }

  protected set<K extends keyof CustomerDraft>(key: K, value: CustomerDraft[K]): void {
    this.draft.update((current) => ({ ...current, [key]: value }));
  }

  protected openManager(resource: LookupResource): void {
    this.managerResource.set(resource);
    this.managerOpen.set(true);
  }

  protected onCreated(resource: LookupResource, entity: NamedEntity): void {
    if (resource === 'areas') this.set('areaId', entity.id);
    if (resource === 'referrals') this.set('referredId', entity.id);
  }

  protected openEditor(row: Customer | null): void {
    this.editing.set(row);
    this.draft.set(
      row
        ? {
            customerName: row.customerName,
            contactNumber: row.contactNumber ?? '',
            contactPerson: row.contactPerson ?? '',
            contactPersonMobileNo: row.contactPersonMobileNo ?? '',
            address: row.address ?? '',
            areaId: row.areaId,
            referredId: row.referredId,
          }
        : EMPTY_DRAFT,
    );
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const draft = this.draft();
    const payload: Partial<Customer> = {
      customerName: draft.customerName.trim(),
      contactNumber: draft.contactNumber,
      contactPerson: draft.contactPerson,
      contactPersonMobileNo: draft.contactPersonMobileNo,
      address: oneLine(draft.address),
      areaId: toId(draft.areaId),
      referredId: toId(draft.referredId),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.customers.update(editing.id, payload);
        toast.success('Customer saved', `${payload.customerName} was updated.`);
      } else {
        await posApi.customers.create(payload);
        toast.success('Customer registered', `${payload.customerName} can now be invoiced.`);
      }
      this.editorOpen.set(false);
      await this.reload();
      void lookups.refresh('customers');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: Customer): Promise<void> {
    if (!(await confirm.askDelete(`customer “${row.customerName}”`))) return;
    try {
      await posApi.customers.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Customer deleted', `${row.customerName} was removed.`);
      void lookups.refresh('customers');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Customer: row.customerName,
      Contact: row.contactNumber,
      Person: row.contactPerson,
      Area: row.areaName,
      'Referred by': row.referredName,
      Address: row.address,
      Balance: row.balance,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('customers', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Customers',
      subtitle: `${filtered.length} of ${this.rows().length} registered`,
      filename: 'customers',
      landscape: true,
      filters: [
        { label: 'Area', value: this.state().areas.find((a) => String(a.id) === this.areaFilter())?.name ?? 'All areas' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Customers', value: String(filtered.length) },
        { label: 'Total receivable', value: currency(this.receivable()) },
        { label: 'Carrying a balance', value: String(this.withBalance()) },
      ],
      sections: [
        {
          rows: this.reportRows(),
          totals: { Balance: sum(filtered, (row) => row.balance ?? 0) },
          emptyMessage: 'No customers match this search.',
        },
      ],
    });
  }
}
