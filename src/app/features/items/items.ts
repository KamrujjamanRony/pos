import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, matches, money, round2 } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item, NamedEntity } from '@/lib/models';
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
import { UiNumberInput } from '@/ui/number-input';
import { UiBadge, UiField, UiPageHeader } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';
import { ITEM_LOOKUPS, LookupManager, type LookupResource } from '../masters/lookup-manager';

type Key = number | string | null;

interface ItemDraft {
  code: string;
  name: string;
  model: string;
  purchasePrice: number;
  salesPrice: number;
  reorderQuantity: number;
  description: string;
  categoryId: Key;
  unitId: Key;
  brandId: Key;
  originId: Key;
}

type LookupField = 'categoryId' | 'unitId' | 'brandId' | 'originId';

const LOOKUP_FIELDS: {
  label: string;
  resource: 'categories' | 'units' | 'brands' | 'origins';
  field: LookupField;
  placeholder: string;
}[] = [
  { label: 'Category', resource: 'categories', field: 'categoryId', placeholder: 'Choose a category' },
  { label: 'Unit', resource: 'units', field: 'unitId', placeholder: 'Choose a unit' },
  { label: 'Brand', resource: 'brands', field: 'brandId', placeholder: 'Choose a brand' },
  { label: 'Origin', resource: 'origins', field: 'originId', placeholder: 'Country of origin' },
];

const toId = (value: Key) => (value === null || value === '' ? null : Number(value));
const missing = (value: Key) => value === null || value === '';
const marginValue = (row: Pick<Item, 'salesPrice' | 'purchasePrice'>) =>
  row.salesPrice ? ((row.salesPrice - row.purchasePrice) / row.salesPrice) * 100 : 0;

const COLUMNS: Column<Item>[] = [
  { key: 'code', header: 'Code', value: (row) => row.code, kind: 'mono', width: '110px' },
  {
    key: 'name',
    header: 'Item',
    value: (row) => row.name,
    kind: 'strong',
    sub: (row) => [row.brandName, row.model].filter(Boolean).join(' · '),
  },
  { key: 'category', header: 'Category', value: (row) => row.categoryName ?? '—', hideOnMobile: true },
  { key: 'unit', header: 'Unit', value: (row) => row.unitName ?? '—', hideOnMobile: true },
  { key: 'purchasePrice', header: 'Purchase', value: (row) => row.purchasePrice, kind: 'money', align: 'right', hideOnMobile: true },
  { key: 'salesPrice', header: 'Sales', value: (row) => row.salesPrice, kind: 'money', align: 'right' },
  {
    key: 'margin',
    header: 'Margin',
    value: (row) => `${round2(marginValue(row))}%`,
    align: 'right',
    kind: 'badge',
    tone: (row) => (marginValue(row) >= 15 ? 'pos' : marginValue(row) >= 7 ? 'warn' : 'neg'),
    hideOnMobile: true,
  },
];

@Component({
  selector: 'app-items',
  imports: [
    RouterLink,
    UiButton,
    UiCombobox,
    UiFilterBar,
    UiIcon,
    UiModal,
    UiNumberInput,
    UiBadge,
    UiField,
    UiPageHeader,
    UiTable,
    LookupManager,
  ],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="tag" title="Item registration" subtitle="The catalogue every sale, purchase and stock movement points at.">
        <ui-button variant="outline" icon="layers" (pressed)="manage('categories')">Master lists</ui-button>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New item</ui-button>
      </ui-page-header>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find an item"
        placeholder="Search by name, code or model…"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-48">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="item-category">Category</label>
          <select id="item-category" class="ctl" [value]="categoryFilter()" (change)="categoryFilter.set($any($event.target).value)">
            <option value="">All categories</option>
            @for (category of state().categories; track category.id) {
              <option [value]="category.id">{{ category.name }}</option>
            }
          </select>
        </div>
      </ui-filter-bar>

      <div class="grid gap-3 sm:grid-cols-3">
        @for (tile of summary(); track tile.label; let index = $index) {
          <div class="surface-card stagger flex items-center gap-3 p-3.5" [style.--i]="index">
            <span [class]="'grid size-10 place-items-center rounded-xl ' + tile.chip">
              <ui-badge [tone]="tile.tone">{{ tile.short }}</ui-badge>
            </span>
            <div>
              <p class="text-[12px] text-muted">{{ tile.label }}</p>
              <p class="num text-[17px] font-semibold text-ink">{{ tile.value }}</p>
            </div>
          </div>
        }
      </div>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No items match"
        emptyMessage="Adjust the search, or register the first item."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <a
            [class]="iconLink"
            routerLink="/customers/prices"
            [queryParams]="{ itemId: row.id }"
            [attr.aria-label]="'Customer rates for ' + row.name"
            title="Customer rates"
          >
            <ui-icon name="percent" [size]="16" />
          </a>
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit item" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete item" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit item' : 'Register item'"
        subheading="Codes must be unique; prices seed every new document line."
      >
        <form class="grid gap-4 sm:grid-cols-2" (submit)="save($event)">
          <ui-field label="Item code" for="item-code" [required]="true" [error]="errors().code">
            <input id="item-code" data-autofocus type="text" class="ctl" [value]="draft().code" (input)="set('code', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Item name" for="item-name" [required]="true" [error]="errors().name">
            <input id="item-name" type="text" class="ctl" [value]="draft().name" (input)="set('name', $any($event.target).value)" />
          </ui-field>
          <ui-field label="Model" for="item-model">
            <input id="item-model" type="text" class="ctl" [value]="draft().model" (input)="set('model', $any($event.target).value)" />
          </ui-field>
          @for (lookup of lookupFields; track lookup.field) {
            <ui-field [label]="lookup.label" [for]="'item-' + lookup.field" [required]="true" [error]="errors()[lookup.field]">
              <div class="flex gap-2">
                <div class="min-w-0 flex-1">
                  <ui-combobox
                    [inputId]="'item-' + lookup.field"
                    [options]="state()[lookup.resource]"
                    [labelOf]="nameOf"
                    [keyOf]="idOf"
                    [value]="draft()[lookup.field]"
                    (valueChange)="set(lookup.field, $event)"
                    [placeholder]="lookup.placeholder"
                    [invalid]="!!errors()[lookup.field]"
                  />
                </div>
                <ui-button
                  variant="outline"
                  icon="plus"
                  [ariaLabel]="'Add or edit ' + lookup.label.toLowerCase() + ' list'"
                  (pressed)="manage(lookup.resource)"
                >
                  Add
                </ui-button>
              </div>
            </ui-field>
          }
          <ui-field label="Reorder quantity" for="item-reorder" hint="Drives the reorder watchlist.">
            <ui-number-input
              [integer]="true"
              inputId="item-reorder"
              [value]="draft().reorderQuantity"
              (valueChange)="set('reorderQuantity', $event)"
            />
          </ui-field>
          <ui-field label="Purchase price" for="item-purchase" [required]="true" [error]="errors().purchasePrice">
            <ui-number-input inputId="item-purchase" [value]="draft().purchasePrice" (valueChange)="set('purchasePrice', $event)" />
          </ui-field>
          <ui-field label="Sales price" for="item-sales" [required]="true" [error]="errors().salesPrice" [hint]="marginHint()">
            <ui-number-input inputId="item-sales" [value]="draft().salesPrice" (valueChange)="set('salesPrice', $event)" />
          </ui-field>
          <ui-field label="Description" for="item-description" class="sm:col-span-2">
            <textarea
              id="item-description"
              class="ctl"
              rows="2"
              [value]="draft().description"
              (input)="set('description', $any($event.target).value)"
            ></textarea>
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" (pressed)="save()">
            {{ editing() ? 'Save item' : 'Register item' }}
          </ui-button>
        </div>
      </ui-modal>

      <app-lookup-manager
        [(open)]="managerOpen"
        [initial]="managerResource()"
        [resources]="itemLookups"
        (created)="onLookupCreated($event.resource, $event.entity)"
      />
    </div>
  `,
})
export class ItemsPage {
  protected readonly columns = COLUMNS;
  protected readonly lookupFields = LOOKUP_FIELDS;
  protected readonly itemLookups = ITEM_LOOKUPS;
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<Item>(() => posApi.items.search({}));
  protected readonly search = signal('');
  protected readonly categoryFilter = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<Item | null>(null);
  private readonly touched = signal(false);
  protected readonly managerOpen = signal(false);
  protected readonly managerResource = signal<LookupResource>('categories');
  protected readonly draft = signal<ItemDraft>({
    code: '',
    name: '',
    model: '',
    purchasePrice: 0,
    salesPrice: 0,
    reorderQuantity: 0,
    description: '',
    categoryId: null,
    unitId: null,
    brandId: null,
    originId: null,
  });

  protected readonly filtered = computed(() => {
    const search = this.search();
    const categoryFilter = this.categoryFilter();
    return this.store.rows().filter((row) => {
      const inCategory = !categoryFilter || String(row.categoryId) === categoryFilter;
      const hit = matches(row.name, search) || matches(row.code, search) || matches(row.model, search);
      return inCategory && hit;
    });
  });

  protected readonly summary = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Items listed', value: String(filtered.length), short: 'SKU', tone: 'brand' as const, chip: 'bg-brand-soft' },
      {
        label: 'Catalogue cost',
        value: currency(filtered.reduce((total, row) => total + row.purchasePrice, 0)),
        short: '৳',
        tone: 'info' as const,
        chip: 'bg-info-soft',
      },
      {
        label: 'Average margin',
        value: `${(filtered.length ? filtered.reduce((total, row) => total + marginValue(row), 0) / filtered.length : 0).toFixed(1)}%`,
        short: '%',
        tone: 'pos' as const,
        chip: 'bg-pos-soft',
      },
    ];
  });

  // The API cannot even read an item without all four lookups (it answers
  // "The request field is required."), so they are required here too.
  protected readonly errors = computed(() => {
    const touched = this.touched();
    const draft = this.draft();
    return {
      code: touched && !draft.code.trim() ? 'A code is required.' : '',
      name: touched && !draft.name.trim() ? 'A name is required.' : '',
      purchasePrice: touched && draft.purchasePrice < 0 ? 'Cannot be negative.' : '',
      salesPrice: touched && draft.salesPrice < 0 ? 'Cannot be negative.' : '',
      categoryId: touched && missing(draft.categoryId) ? 'Choose a category.' : '',
      unitId: touched && missing(draft.unitId) ? 'Choose a unit.' : '',
      brandId: touched && missing(draft.brandId) ? 'Choose a brand.' : '',
      originId: touched && missing(draft.originId) ? 'Choose an origin.' : '',
    };
  });

  protected readonly marginHint = computed(() => {
    const draft = this.draft();
    return !draft.purchasePrice || !draft.salesPrice
      ? 'Margin is calculated once both prices are set.'
      : `Margin ${marginValue(draft).toFixed(1)}% · ${money(draft.salesPrice - draft.purchasePrice)} per unit.`;
  });

  constructor() {
    void lookups.ensure();
    this.load();
  }

  protected load(): void {
    void this.store.load();
  }

  protected set<K extends keyof ItemDraft>(key: K, value: ItemDraft[K]): void {
    this.draft.update((current) => ({ ...current, [key]: value }));
  }

  protected openEditor(row: Item | null): void {
    this.editing.set(row);
    this.touched.set(false);
    this.draft.set(
      row
        ? {
            code: row.code,
            name: row.name,
            model: row.model ?? '',
            purchasePrice: row.purchasePrice,
            salesPrice: row.salesPrice,
            reorderQuantity: row.reorderQuantity ?? 0,
            description: row.description ?? '',
            categoryId: row.categoryId,
            unitId: row.unitId,
            brandId: row.brandId,
            originId: row.originId,
          }
        : {
            code: `ITM-${String(this.store.rows().length + 1).padStart(3, '0')}`,
            name: '',
            model: '',
            purchasePrice: 0,
            salesPrice: 0,
            reorderQuantity: 5,
            description: '',
            categoryId: null,
            unitId: this.state().units[0]?.id ?? null,
            brandId: null,
            originId: null,
          },
    );
    this.editorOpen.set(true);
  }

  /** Opens the passcode-protected editor for one of the four master lists. */
  protected manage(resource: LookupResource): void {
    this.managerResource.set(resource);
    this.managerOpen.set(true);
  }

  /** A value added from the editor is selected straight away in the open form. */
  protected onLookupCreated(resource: LookupResource, entity: NamedEntity): void {
    const field = LOOKUP_FIELDS.find((candidate) => candidate.resource === resource)?.field;
    if (field) this.set(field, entity.id);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    const draft = this.draft();
    const lookupsMissing = [draft.categoryId, draft.unitId, draft.brandId, draft.originId].some(missing);
    if (!draft.code.trim() || !draft.name.trim() || draft.purchasePrice < 0 || draft.salesPrice < 0 || lookupsMissing) return;
    this.saving.set(true);
    const payload: Partial<Item> = {
      code: draft.code.trim(),
      name: draft.name.trim(),
      model: draft.model,
      purchasePrice: draft.purchasePrice,
      salesPrice: draft.salesPrice,
      reorderQuantity: draft.reorderQuantity,
      description: draft.description,
      categoryId: toId(draft.categoryId),
      unitId: toId(draft.unitId),
      brandId: toId(draft.brandId),
      originId: toId(draft.originId),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.items.update(editing.id, payload);
        toast.success('Item saved', `${payload.name} was updated.`);
      } else {
        await posApi.items.create(payload);
        toast.success('Item registered', `${payload.name} is now in the catalogue.`);
      }
      this.editorOpen.set(false);
      this.load();
      void lookups.refresh('items');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: Item): Promise<void> {
    if (!(await confirm.askDelete(`item “${row.name}”`))) return;
    try {
      await posApi.items.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Item deleted', `${row.name} was removed from the catalogue.`);
      void lookups.refresh('items');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Code: row.code,
      Name: row.name,
      Model: row.model,
      Category: row.categoryName,
      Unit: row.unitName,
      Brand: row.brandName,
      Origin: row.originName,
      Purchase: row.purchasePrice,
      Sales: row.salesPrice,
      'Reorder qty': row.reorderQuantity,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('items', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Item catalogue',
      subtitle: `${this.filtered().length} of ${this.store.rows().length} items`,
      filename: 'items',
      landscape: true,
      filters: [
        {
          label: 'Category',
          value: this.state().categories.find((row) => String(row.id) === this.categoryFilter())?.name ?? 'All categories',
        },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: this.summary().map(({ label, value }) => ({ label, value })),
      sections: [{ rows: this.reportRows(), emptyMessage: 'No items match this search.' }],
    });
  }
}
