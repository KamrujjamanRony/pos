import { Component, computed, signal } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item, ItemOpening, NamedEntity } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

type Key = number | string | null;

const COLUMNS: Column<ItemOpening>[] = [
  { key: 'itemName', header: 'Item', value: (row) => row.itemName ?? '—', kind: 'strong', sub: (row) => row.remarks },
  { key: 'branchName', header: 'Branch', value: (row) => row.branchName ?? '—' },
  { key: 'openingDate', header: 'As on', value: (row) => row.openingDate, kind: 'date', hideOnMobile: true },
  { key: 'quantity', header: 'Quantity', value: (row) => row.quantity, kind: 'number', align: 'right' },
  { key: 'rate', header: 'Rate', value: (row) => row.rate, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'value', header: 'Value', value: (row) => row.quantity * row.rate, kind: 'money', align: 'right' },
];

@Component({
  selector: 'app-item-openings',
  imports: [UiButton, UiCombobox, UiFilterBar, UiModal, UiNumberInput, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="database"
        title="Opening stock"
        subtitle="The quantities each branch started with, before any document was raised."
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
        placeholder="Item or branch…"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [pageSize]="15"
        emptyTitle="No opening balances"
        emptyMessage="Record what each branch held on day one."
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
        [heading]="editing() ? 'Edit opening stock' : 'Add opening stock'"
        subheading="Opening rows sit before every document in the stock ledger."
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <ui-field label="Item" for="io-item" [required]="true">
            <ui-combobox
              inputId="io-item"
              [options]="state().items"
              [labelOf]="itemLabel"
              [keyOf]="idOf"
              [subOf]="itemSub"
              [(value)]="itemId"
              (selected)="onItem($event)"
              placeholder="Choose an item"
            />
          </ui-field>
          <ui-field label="Branch" for="io-branch" [required]="true">
            <ui-combobox
              inputId="io-branch"
              [options]="state().branches"
              [labelOf]="nameOf"
              [keyOf]="idOf"
              [(value)]="branchId"
              placeholder="Choose a branch"
            />
          </ui-field>
          <ui-field label="Opening date" for="io-date" [required]="true">
            <input id="io-date" type="date" class="ctl" [value]="openingDate()" (input)="openingDate.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Quantity" for="io-qty" [required]="true">
            <ui-number-input [integer]="true" inputId="io-qty" [(value)]="quantity" />
          </ui-field>
          <ui-field label="Rate at cost" for="io-rate" [hint]="'Opening value ' + currency(quantity() * rate())">
            <ui-number-input inputId="io-rate" [(value)]="rate" />
          </ui-field>
          <ui-field label="Remarks" for="io-remarks">
            <input id="io-remarks" type="text" class="ctl" [value]="remarks()" (input)="remarks.set($any($event.target).value)" />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!itemId() || !branchId()" (pressed)="save()">
            {{ editing() ? 'Save opening' : 'Add opening' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class ItemOpeningsPage {
  protected readonly columns = COLUMNS;
  protected readonly currency = currency;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly itemLabel = (row: Item) => row.name;
  protected readonly itemSub = (row: Item) => row.code;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<ItemOpening>(() => posApi.itemOpenings.search({}));
  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<ItemOpening | null>(null);
  protected readonly itemId = signal<Key>(null);
  protected readonly branchId = signal<Key>(null);
  protected readonly openingDate = signal(today());
  protected readonly quantity = signal(0);
  protected readonly rate = signal(0);
  protected readonly remarks = signal('Opening stock');

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? `${row.itemName} ${row.branchName}`.toLowerCase().includes(needle) : true));
  });

  protected readonly tiles = computed(() => [
    { label: 'Opening rows', value: String(this.filtered().length) },
    { label: 'Units', value: String(sum(this.filtered(), (row) => row.quantity)) },
    { label: 'Opening value', value: currency(sum(this.filtered(), (row) => row.quantity * row.rate)) },
  ]);

  constructor() {
    void lookups.ensure();
    this.load();
  }

  protected load(): void {
    void this.store.load();
  }

  protected onItem(item: Item): void {
    this.rate.update((current) => current || item.purchasePrice);
  }

  protected openEditor(row: ItemOpening | null): void {
    this.editing.set(row);
    this.itemId.set(row?.itemId ?? null);
    this.branchId.set(row?.branchId ?? this.state().branches[0]?.id ?? null);
    this.openingDate.set(row?.openingDate?.slice(0, 10) ?? today());
    this.quantity.set(row?.quantity ?? 0);
    this.rate.set(row?.rate ?? 0);
    this.remarks.set(row ? (row.remarks ?? '') : 'Opening stock');
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const payload: Partial<ItemOpening> = {
      itemId: Number(this.itemId()),
      branchId: Number(this.branchId()),
      openingDate: this.openingDate(),
      quantity: this.quantity(),
      rate: this.rate(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.itemOpenings.update(editing.id, payload);
        toast.success('Opening saved', 'The stock ledger has been rebased.');
      } else {
        await posApi.itemOpenings.create(payload);
        toast.success('Opening added', 'The branch now has an opening quantity.');
      }
      this.editorOpen.set(false);
      this.load();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: ItemOpening): Promise<void> {
    if (!(await confirm.askDelete(`opening for ${row.itemName}`))) return;
    try {
      await posApi.itemOpenings.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Opening deleted', 'The stock ledger has been rebased.');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Item: row.itemName,
      Branch: row.branchName,
      Date: row.openingDate,
      Quantity: row.quantity,
      Rate: row.rate,
      Value: row.quantity * row.rate,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('opening-stock', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Opening stock',
      subtitle: 'What each item carried into this book',
      filename: 'opening-stock',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Quantity: sum(filtered, (row) => row.quantity),
            Value: sum(filtered, (row) => row.quantity * row.rate),
          },
          emptyMessage: 'No opening stock recorded.',
        },
      ],
    });
  }
}
