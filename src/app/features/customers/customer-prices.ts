import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { invalidateCustomerPrices } from '@/lib/customer-prices';
import { currency, downloadCsv, money, round2 } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Customer, CustomerItemPrice, Item } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiIcon } from '@/ui/icon';
import { UiNumberInput } from '@/ui/number-input';
import { UiSegmented } from '@/ui/overlays';
import { UiBadge, UiCard, UiEmpty, UiField, UiPageHeader, UiSkeleton, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

type View = 'customer' | 'item';

/** One editable row of a customer's price list. `id` is null until saved. */
interface PriceLine {
  key: string;
  id: number | null;
  itemId: number;
  salesPrice: number;
  remarks: string;
  /** What the server holds, to tell an edited row from an untouched one. */
  saved: { salesPrice: number; remarks: string } | null;
}

const VIEW_OPTIONS = [
  { value: 'customer' as const, label: 'By customer', icon: 'users' as const },
  { value: 'item' as const, label: 'By item', icon: 'tag' as const },
];

const TH = 'px-3 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';
const idOf = (row: { id: number }) => row.id;
const customerLabel = (row: Customer) => row.customerName;
const customerSub = (row: Customer) => row.contactNumber;
const itemLabel = (row: Item) => row.name;
const itemSub = (row: Item) => `${row.code} · ${currency(row.salesPrice)}`;

let lineSeed = 0;
const toLine = (row: CustomerItemPrice): PriceLine => ({
  key: `cp-${lineSeed++}`,
  id: row.id,
  itemId: row.itemId,
  salesPrice: row.salesPrice,
  remarks: row.remarks ?? '',
  saved: { salesPrice: row.salesPrice, remarks: row.remarks ?? '' },
});

const isDirty = (line: PriceLine) =>
  !line.saved || line.saved.salesPrice !== line.salesPrice || line.saved.remarks !== line.remarks;

/** Percentage below (negative) or above the item's list price. */
const deltaPercent = (rate: number, list: number) => (list ? ((rate - list) / list) * 100 : 0);

/* ------------------------------------------------------------------ *
 * One customer's list: add, edit and remove agreed rates.
 * ------------------------------------------------------------------ */
@Component({
  selector: 'app-prices-by-customer',
  imports: [UiButton, UiCombobox, UiIcon, UiNumberInput, UiBadge, UiCard, UiEmpty, UiField, UiSkeleton, UiTile],
  template: `
    <ui-card heading="Customer" icon="users">
      <div class="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <ui-field label="Whose price list?" for="cp-customer" [hint]="customerHint()">
          @for (key of [pickerKey()]; track key) {
            <ui-combobox
              inputId="cp-customer"
              [options]="customers()"
              [labelOf]="customerLabel"
              [keyOf]="idOf"
              [subOf]="customerSub"
              [value]="customerId()"
              (valueChange)="switchCustomer($event)"
              [clearable]="false"
              [placeholder]="ready() ? 'Choose a hospital, clinic or lab' : 'Loading customers…'"
            />
          }
        </ui-field>
        @if (customer()) {
          <div class="flex flex-wrap gap-2">
            <ui-button variant="outline" icon="printer" [disabled]="!lines().length" (pressed)="printList()">Print rate card</ui-button>
            <ui-button variant="outline" icon="download" [disabled]="!lines().length" (pressed)="exportCsv()">CSV</ui-button>
            <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!dirty().length" (pressed)="save()">
              {{ dirty().length ? 'Save ' + dirty().length + ' change' + (dirty().length === 1 ? '' : 's') : 'Saved' }}
            </ui-button>
          </div>
        }
      </div>
    </ui-card>

    @if (!customerId()) {
      <div class="surface-card">
        <ui-empty
          title="Pick a customer"
          message="Their agreed rates appear here. Items without a rate are invoiced at the catalogue's sales price."
          icon="percent"
        />
      </div>
    } @else {
      <div class="grid gap-3 sm:grid-cols-3">
        <ui-tile label="Items with an agreed rate" [value]="'' + lines().length" [index]="0" />
        <ui-tile label="Below list price" [value]="'' + below()" [index]="1" />
        <ui-tile label="Average vs list" [value]="(averageDelta() >= 0 ? '+' : '') + averageDelta().toFixed(1) + '%'" [index]="2" />
      </div>

      <ui-card
        heading="Agreed rates"
        [subheading]="dirty().length ? dirty().length + ' unsaved change(s)' : 'Edit a rate, then save'"
        icon="tag"
        [padded]="false"
      >
        <ui-button card-actions variant="soft" size="sm" icon="layers" (pressed)="addAll()">Add whole catalogue</ui-button>
        <div class="grid gap-3 border-b border-line bg-surface-2/50 p-3.5 lg:grid-cols-[minmax(0,1fr)_14rem_auto]">
          <ui-combobox
            [options]="items()"
            [labelOf]="itemLabel"
            [keyOf]="idOf"
            [subOf]="itemSub"
            [value]="null"
            [action]="true"
            (selected)="addItem($event)"
            ariaLabel="Add an item to this price list"
            placeholder="Add an item to this price list…"
            searchPlaceholder="Item name, code or model…"
          />
          <div class="flex">
            <label class="sr-only" for="cp-percent">Percent off list price</label>
            <ui-number-input inputId="cp-percent" inputClass="ctl min-w-0 rounded-r-none" placeholder="% off list" [(value)]="percentOff" />
            <button
              type="button"
              class="shrink-0 rounded-r-xl border border-l-0 border-line bg-surface px-3 text-[12.5px] font-semibold text-brand-text transition hover:bg-surface-2 disabled:opacity-45"
              [disabled]="!percentOff() || !lines().length"
              (click)="applyDiscount()"
            >
              Apply to all
            </button>
          </div>
          <div class="relative">
            <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint">
              <ui-icon name="search" [size]="15" />
            </span>
            <input
              type="search"
              class="ctl pl-9"
              placeholder="Filter this list…"
              aria-label="Filter this price list"
              [value]="search()"
              (input)="search.set($any($event.target).value)"
            />
          </div>
        </div>

        @if (loading()) {
          <div class="p-4">
            <ui-skeleton [count]="5" [height]="40" />
          </div>
        } @else if (visible().length) {
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead>
                <tr class="border-b border-line bg-surface-2/40">
                  <th [class]="th">Item</th>
                  <th [class]="th + ' w-28 text-right'">List price</th>
                  <th [class]="th + ' w-36 text-right'">Agreed rate</th>
                  <th [class]="th + ' w-24 text-right'">vs list</th>
                  <th [class]="th + ' w-56'">Remarks</th>
                  <th class="w-20 px-3 py-2.5"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (line of visible(); track line.key; let i = $index) {
                  @let item = itemById().get(line.itemId);
                  @let list = item?.salesPrice ?? 0;
                  @let delta = deltaPercent(line.salesPrice, list);
                  @let name = item?.name ?? 'Item #' + line.itemId;
                  <tr
                    [class]="'stagger border-b border-line/70 last:border-0 ' + (isDirty(line) ? 'bg-warn-soft/35' : '')"
                    [style.--i]="i < 20 ? i : 20"
                  >
                    <td class="px-3 py-2">
                      <p class="font-medium text-ink">
                        {{ name }}
                        @if (line.id === null) {
                          <span class="ml-2 align-middle"><ui-badge tone="brand">New</ui-badge></span>
                        }
                      </p>
                      <p class="text-[12px] text-faint">{{ itemDetail(item) }}</p>
                    </td>
                    <td class="num px-3 py-2 text-right text-muted">{{ money(list) }}</td>
                    <td class="px-3 py-2">
                      <ui-number-input
                        inputClass="ctl ctl-sm text-right"
                        [value]="line.salesPrice"
                        [ariaLabel]="'Agreed rate for ' + name"
                        (valueChange)="patch(line.key, { salesPrice: $event })"
                      />
                    </td>
                    <td class="px-3 py-2 text-right">
                      <span
                        [class]="'num text-[12.5px] font-semibold ' + (delta < -0.05 ? 'text-pos' : delta > 0.05 ? 'text-warn' : 'text-faint')"
                        >{{ delta > 0 ? '+' : '' }}{{ delta.toFixed(1) }}%</span
                      >
                    </td>
                    <td class="px-3 py-2">
                      <input
                        type="text"
                        class="ctl ctl-sm"
                        placeholder="Tender ref, validity…"
                        [value]="line.remarks"
                        [attr.aria-label]="'Remarks for ' + name"
                        (input)="patch(line.key, { remarks: $any($event.target).value })"
                      />
                    </td>
                    <td class="px-3 py-2">
                      <div class="flex justify-end gap-1">
                        <ui-button
                          variant="ghost"
                          size="icon"
                          icon="eye"
                          [ariaLabel]="'Every customer\\'s rate for ' + name"
                          title="Rates for this item"
                          (pressed)="openItem.emit(line.itemId)"
                        />
                        <ui-button variant="ghost" size="icon" icon="trash" [ariaLabel]="'Remove the rate for ' + name" (pressed)="removeLine(line)" />
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <ui-empty
            [title]="lines().length ? 'Nothing matches that filter' : 'No agreed rates yet'"
            [message]="
              lines().length
                ? 'Clear the filter to see the whole list.'
                : 'Add the items this customer buys at a negotiated rate. Everything else stays at list price.'
            "
            icon="tag"
          />
        }
      </ui-card>
    }
  `,
  host: { class: 'contents' },
})
export class PricesByCustomer {
  readonly customers = input.required<Customer[]>();
  readonly items = input.required<Item[]>();
  readonly ready = input(false);
  readonly customerId = input<number | null>(null);
  readonly customerChange = output<number | null>();
  readonly openItem = output<number>();

  protected readonly th = TH;
  protected readonly idOf = idOf;
  protected readonly customerLabel = customerLabel;
  protected readonly customerSub = customerSub;
  protected readonly itemLabel = itemLabel;
  protected readonly itemSub = itemSub;
  protected readonly money = money;
  protected readonly deltaPercent = deltaPercent;
  protected readonly isDirty = isDirty;

  protected readonly lines = signal<PriceLine[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly search = signal('');
  protected readonly percentOff = signal(0);
  /** Re-creates the picker when a switch is cancelled, so it shows the list still open. */
  protected readonly pickerKey = signal(0);

  protected readonly customer = computed(() => this.customers().find((row) => row.id === this.customerId()));
  protected readonly itemById = computed(() => new Map(this.items().map((item) => [item.id, item])));
  protected readonly dirty = computed(() => this.lines().filter(isDirty));
  protected readonly customerHint = computed(() => {
    const customer = this.customer();
    return customer ? [customer.contactPerson, customer.areaName, customer.contactNumber].filter(Boolean).join(' · ') : '';
  });

  protected readonly visible = computed(() => {
    const needle = this.search().trim().toLowerCase();
    const lines = this.lines();
    if (!needle) return lines;
    return lines.filter((line) => {
      const item = this.itemById().get(line.itemId);
      return `${item?.name} ${item?.code} ${item?.model} ${line.remarks}`.toLowerCase().includes(needle);
    });
  });

  protected readonly below = computed(
    () => this.lines().filter((line) => line.salesPrice < (this.itemById().get(line.itemId)?.salesPrice ?? line.salesPrice)).length,
  );
  protected readonly averageDelta = computed(() => {
    const lines = this.lines();
    return lines.length
      ? lines.reduce(
          (total, line) => total + deltaPercent(line.salesPrice, this.itemById().get(line.itemId)?.salesPrice ?? line.salesPrice),
          0,
        ) / lines.length
      : 0;
  });

  constructor() {
    effect(() => {
      const id = this.customerId();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: number | null): Promise<void> {
    this.search.set('');
    if (!id) {
      this.lines.set([]);
      return;
    }
    this.loading.set(true);
    try {
      const rows = await posApi.customerItemPrices.search({ customerId: id });
      this.lines.set(rows.filter((row) => row.customerId == null || row.customerId === id).map(toLine));
    } catch {
      this.lines.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  protected itemDetail(item: Item | undefined): string {
    return [item?.code, item?.unitName, item?.brandName].filter(Boolean).join(' · ');
  }

  protected async switchCustomer(value: number | string | null): Promise<void> {
    const dirty = this.dirty().length;
    if (
      dirty &&
      !(await confirm.ask({
        title: 'Discard unsaved rates?',
        message: `${dirty} rate(s) on this list have not been saved.`,
        confirmLabel: 'Discard',
        tone: 'danger',
      }))
    ) {
      this.pickerKey.update((key) => key + 1);
      return;
    }
    this.customerChange.emit(value === null ? null : Number(value));
  }

  protected patch(key: string, changes: Partial<PriceLine>): void {
    this.lines.update((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  protected addItem(item: Item): void {
    const existing = this.lines().find((line) => line.itemId === item.id);
    if (existing) {
      toast.info('Already on the list', `${item.name} has a rate for this customer — edit it below.`);
      return;
    }
    this.lines.update((current) => [
      { key: `cp-${lineSeed++}`, id: null, itemId: item.id, salesPrice: item.salesPrice, remarks: '', saved: null },
      ...current,
    ]);
  }

  /** Adds every catalogue item not yet on the list, at list price, ready to adjust. */
  protected addAll(): void {
    const onList = new Set(this.lines().map((line) => line.itemId));
    const missing = this.items().filter((item) => !onList.has(item.id));
    if (!missing.length) return void toast.info('Nothing to add', 'Every catalogue item already has a rate.');
    this.lines.update((current) => [
      ...current,
      ...missing.map((item) => ({
        key: `cp-${lineSeed++}`,
        id: null,
        itemId: item.id,
        salesPrice: item.salesPrice,
        remarks: '',
        saved: null,
      })),
    ]);
    toast.info('Items added', `${missing.length} item(s) added at list price. Adjust and save.`);
  }

  protected applyDiscount(): void {
    const percentOff = this.percentOff();
    if (!percentOff) return;
    this.lines.update((current) =>
      current.map((line) => {
        const list = this.itemById().get(line.itemId)?.salesPrice ?? line.salesPrice;
        return { ...line, salesPrice: round2(list * (1 - percentOff / 100)) };
      }),
    );
  }

  protected async removeLine(line: PriceLine): Promise<void> {
    const name = this.itemById().get(line.itemId)?.name ?? 'this item';
    if (line.id === null) {
      this.lines.update((current) => current.filter((candidate) => candidate.key !== line.key));
      return;
    }
    if (!(await confirm.askDelete(`the agreed rate for ${name}`))) return;
    try {
      await posApi.customerItemPrices.remove(line.id);
      this.lines.update((current) => current.filter((candidate) => candidate.key !== line.key));
      invalidateCustomerPrices(this.customerId());
      toast.success('Rate removed', `${name} goes back to its list price for ${this.customer()?.customerName ?? 'this customer'}.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  /**
   * New rates are created one by one and edited rates go up in a single PATCH —
   * so a save never rewrites rates the user did not touch.
   */
  protected async save(): Promise<void> {
    const customerId = this.customerId();
    const dirty = this.dirty();
    if (!customerId || !dirty.length) return;
    const invalid = dirty.find((line) => !(line.salesPrice >= 0));
    if (invalid) return void toast.warn('Check the rates', 'Every rate must be zero or more.');

    this.saving.set(true);
    const created = dirty.filter((line) => line.id === null);
    const changed = dirty.filter((line) => line.id !== null);
    try {
      for (const line of created) {
        await posApi.customerItemPrices.create({
          customerId,
          itemId: line.itemId,
          salesPrice: line.salesPrice,
          remarks: line.remarks,
          postBy: currentUserName(),
        });
      }
      if (changed.length) {
        await posApi.updateCustomerPrices({
          customerId,
          items: changed.map((line) => ({ itemId: line.itemId, salesPrice: line.salesPrice, remarks: line.remarks })),
          postBy: currentUserName(),
        });
      }
      toast.success('Price list saved', `${dirty.length} rate(s) saved for ${this.customer()?.customerName ?? 'the customer'}.`);
    } catch {
      /* surfaced by the transport; reload shows what did land */
    } finally {
      invalidateCustomerPrices(customerId);
      await this.load(customerId);
      this.saving.set(false);
    }
  }

  private reportRows() {
    return this.lines().map((line) => {
      const item = this.itemById().get(line.itemId);
      return {
        Code: item?.code ?? '',
        Item: item?.name ?? `#${line.itemId}`,
        Unit: item?.unitName ?? '',
        'List price': item?.salesPrice ?? 0,
        'Agreed rate': line.salesPrice,
        Difference: `${deltaPercent(line.salesPrice, item?.salesPrice ?? line.salesPrice).toFixed(1)}%`,
        Remarks: line.remarks,
      };
    });
  }

  protected exportCsv(): void {
    const customer = this.customer();
    if (customer) downloadCsv(`price-list-${customer.customerName}`, this.reportRows());
  }

  /** The rate card handed to the customer's purchase department. */
  protected printList(): void {
    const customer = this.customer();
    if (!customer) return;
    print.document({
      title: 'Price agreement',
      documentNo: customer.customerName,
      filename: `price-list-${customer.customerName.toLowerCase().replace(/\s+/g, '-')}`,
      meta: [
        { label: 'Items', value: String(this.lines().length) },
        { label: 'Average vs list', value: `${this.averageDelta().toFixed(1)}%` },
      ],
      parties: [
        { heading: 'Customer', lines: [customer.customerName, customer.contactPerson, customer.contactNumber, customer.address] },
      ],
      section: {
        columns: [
          { key: 'Code', align: 'left' },
          { key: 'Item', align: 'left' },
          { key: 'Unit', align: 'left' },
          { key: 'List price', align: 'right' },
          { key: 'Agreed rate', align: 'right' },
        ],
        rows: this.reportRows(),
      },
      note: 'Rates apply to new invoices until revised. Prices are in taka and exclude delivery.',
      signatures: ['For the customer', 'Authorised signature'],
    });
  }
}

/* ------------------------------------------------------------------ *
 * One item across customers: who pays what for it.
 * ------------------------------------------------------------------ */
@Component({
  selector: 'app-prices-by-item',
  imports: [RouterLink, UiButton, UiCombobox, UiCard, UiEmpty, UiField, UiTable],
  template: `
    <ui-card heading="Item" icon="tag">
      <div class="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <ui-field label="Which item?" for="cp-item" [hint]="itemHint()">
          <ui-combobox
            inputId="cp-item"
            [options]="items()"
            [labelOf]="itemLabel"
            [keyOf]="idOf"
            [subOf]="itemSub"
            [value]="itemId()"
            (valueChange)="itemChange.emit($event === null ? null : +$event)"
            [clearable]="false"
            placeholder="Choose an item"
          />
        </ui-field>
        @if (item()) {
          <ui-button variant="outline" icon="printer" [disabled]="!rows().length" (pressed)="printRates()">Print</ui-button>
        }
      </div>
    </ui-card>

    @if (itemId()) {
      <ui-table
        [rows]="rows()"
        [columns]="columns()"
        [loading]="loading()"
        [initialSort]="{ key: 'salesPrice', direction: 'asc' }"
        emptyTitle="No agreed rates for this item"
        emptyMessage="Every customer is invoiced at the list price. Open a customer's list to agree a rate."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button
            can="edit"
            variant="ghost"
            size="icon"
            icon="edit"
            [ariaLabel]="'Edit ' + customerName(row) + '\\'s price list'"
            (pressed)="openCustomer.emit(row.customerId)"
          />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Remove ' + customerName(row) + '\\'s rate'" (pressed)="remove(row)" />
        </div>
      </ng-template>
    } @else {
      <div class="surface-card">
        <ui-empty title="Pick an item" message="See every customer with an agreed rate for it, cheapest first." icon="tag">
          <a [class]="softLink" routerLink="/catalogue/items">Open the catalogue</a>
        </ui-empty>
      </div>
    }
  `,
  host: { class: 'contents' },
})
export class PricesByItem {
  readonly items = input.required<Item[]>();
  readonly customers = input.required<Customer[]>();
  readonly itemId = input<number | null>(null);
  readonly itemChange = output<number | null>();
  readonly openCustomer = output<number>();

  protected readonly idOf = idOf;
  protected readonly itemLabel = itemLabel;
  protected readonly itemSub = itemSub;
  protected readonly softLink = buttonClass('soft', 'sm');

  protected readonly rows = signal<CustomerItemPrice[]>([]);
  protected readonly loading = signal(false);
  protected readonly item = computed(() => this.items().find((row) => row.id === this.itemId()));
  protected readonly itemHint = computed(() => {
    const item = this.item();
    return item ? `List price ${currency(item.salesPrice)} · cost ${currency(item.purchasePrice)}` : '';
  });

  protected readonly customerName = (row: CustomerItemPrice) =>
    row.customerName ?? this.customers().find((customer) => customer.id === row.customerId)?.customerName ?? `Customer #${row.customerId}`;

  protected readonly columns = computed<Column<CustomerItemPrice>[]>(() => {
    const item = this.item();
    this.customers();
    return [
      { key: 'customer', header: 'Customer', value: this.customerName, kind: 'strong', sub: (row) => row.remarks },
      { key: 'list', header: 'List price', value: () => item?.salesPrice ?? 0, kind: 'money', align: 'right', sortable: false },
      { key: 'salesPrice', header: 'Agreed rate', value: (row) => row.salesPrice, kind: 'money', align: 'right' },
      {
        key: 'delta',
        header: 'vs list',
        value: (row) => `${deltaPercent(row.salesPrice, item?.salesPrice ?? row.salesPrice).toFixed(1)}%`,
        kind: 'badge',
        align: 'right',
        tone: (row) =>
          row.salesPrice < (item?.salesPrice ?? 0) ? 'pos' : row.salesPrice > (item?.salesPrice ?? 0) ? 'warn' : 'neutral',
      },
    ];
  });

  constructor() {
    effect(() => {
      const id = this.itemId();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: number | null): Promise<void> {
    if (!id) {
      this.rows.set([]);
      return;
    }
    this.loading.set(true);
    try {
      const result = await posApi.customerItemPrices.search({ itemId: id });
      this.rows.set(result.filter((row) => row.itemId == null || row.itemId === id));
    } catch {
      this.rows.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  protected async remove(row: CustomerItemPrice): Promise<void> {
    if (!(await confirm.askDelete(`${this.customerName(row)}'s rate for ${this.item()?.name ?? 'this item'}`))) return;
    try {
      await posApi.customerItemPrices.remove(row.id);
      this.rows.update((current) => current.filter((candidate) => candidate.id !== row.id));
      invalidateCustomerPrices(row.customerId);
      toast.success('Rate removed', `${this.customerName(row)} goes back to list price for this item.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  protected printRates(): void {
    const item = this.item();
    if (!item) return;
    print.report({
      title: `Customer rates — ${item.name}`,
      subtitle: `List price ${currency(item.salesPrice)}`,
      filename: `rates-${item.code}`,
      sections: [
        {
          rows: this.rows().map((row) => ({
            Customer: this.customerName(row),
            'Agreed rate': row.salesPrice,
            'vs list': `${deltaPercent(row.salesPrice, item.salesPrice).toFixed(1)}%`,
            Remarks: row.remarks,
          })),
          emptyMessage: 'No customer has an agreed rate for this item.',
        },
      ],
    });
  }
}

@Component({
  selector: 'app-customer-prices',
  imports: [UiPageHeader, UiSegmented, PricesByCustomer, PricesByItem],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="percent"
        title="Customer price list"
        subtitle="Agreed rates per hospital or clinic. Sales invoices and the POS use them automatically."
      >
        <ui-segmented [options]="viewOptions" [(value)]="view" ariaLabel="Price list view" />
      </ui-page-header>

      @if (view() === 'customer') {
        <app-prices-by-customer
          [customers]="state().customers"
          [items]="state().items"
          [ready]="state().ready"
          [customerId]="customerId()"
          (customerChange)="customerId.set($event)"
          (openItem)="openItem($event)"
        />
      } @else {
        <app-prices-by-item
          [items]="state().items"
          [customers]="state().customers"
          [itemId]="itemId()"
          (itemChange)="itemId.set($event)"
          (openCustomer)="openCustomer($event)"
        />
      }
    </div>
  `,
})
export class CustomerPricesPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly viewOptions = VIEW_OPTIONS;
  protected readonly state = watch(lookupStore);

  private readonly initialItem = Number(this.route.snapshot.queryParamMap.get('itemId')) || null;
  protected readonly view = signal<View>(this.initialItem ? 'item' : 'customer');
  protected readonly customerId = signal<number | null>(Number(this.route.snapshot.queryParamMap.get('customerId')) || null);
  protected readonly itemId = signal<number | null>(this.initialItem);

  constructor() {
    void lookups.ensure();

    // Keep the address bar in step, so a price list can be bookmarked or shared.
    effect(() => {
      const view = this.view();
      const itemId = this.itemId();
      const customerId = this.customerId();
      const queryParams =
        view === 'item' ? (itemId ? { itemId } : { view: 'item' }) : customerId ? { customerId } : {};
      untracked(() => void this.router.navigate(['/customers/prices'], { queryParams, replaceUrl: true }));
    });
  }

  protected openItem(id: number): void {
    this.itemId.set(id);
    this.view.set('item');
  }

  protected openCustomer(id: number): void {
    this.customerId.set(id);
    this.view.set('customer');
  }
}
