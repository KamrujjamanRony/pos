import { openFromRoute } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { addDays, clamp, dateRange, downloadCsv, prettyDate, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item, NamedEntity, StockTransfer } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiEmpty, UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

interface TransferLine {
  key: string;
  itemId: number | null;
  itemName: string;
  quantity: number;
  remarks: string;
}

type Key = number | string | null;

let lineSeed = 0;

const COLUMNS: Column<StockTransfer>[] = [
  { key: 'transferNo', header: 'Transfer', value: (row) => row.transferNo, kind: 'mono', width: '130px' },
  { key: 'transferDate', header: 'Date', value: (row) => row.transferDate, kind: 'date', width: '120px' },
  {
    key: 'route',
    header: 'Route',
    value: (row) => `${row.fromBranchName} → ${row.toBranchName}`,
    kind: 'strong',
    sub: (row) => row.remarks,
  },
  { key: 'lines', header: 'Lines', value: (row) => row.details.length, align: 'right', hideOnMobile: true },
  { key: 'totalQuantity', header: 'Units moved', value: (row) => row.totalQuantity ?? 0, kind: 'number', align: 'right' },
];

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** The challan that travels with the goods. */
function printChallan(row: StockTransfer): void {
  print.document({
    title: 'Stock transfer challan',
    documentNo: row.transferNo,
    filename: `transfer-${row.transferNo}`,
    meta: [
      { label: 'Date', value: prettyDate(row.transferDate) },
      { label: 'Units', value: String(row.totalQuantity ?? sum(row.details, (line) => line.quantity)) },
    ],
    parties: [
      { heading: 'From branch', lines: [row.fromBranchName] },
      { heading: 'To branch', lines: [row.toBranchName] },
    ],
    section: {
      columns: [
        { key: 'Item', align: 'left' },
        { key: 'Note', align: 'left' },
        { key: 'Quantity', align: 'right' },
      ],
      rows: row.details.map((line) => ({ Item: line.itemName ?? '—', Note: line.remarks ?? '', Quantity: line.quantity })),
      totals: { Quantity: sum(row.details, (line) => line.quantity) },
    },
    note: row.remarks || undefined,
    signatures: ['Despatched by', 'Received by'],
  });
}

@Component({
  selector: 'app-stock-transfers',
  imports: [UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiNumberInput, UiEmpty, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="transfer" title="Stock transfers" subtitle="Moving units between branches without touching the ledger.">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openCreate()">New transfer</ui-button>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-3">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find a transfer"
        placeholder="Transfer number, branch, remarks…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No transfers in this window"
        emptyMessage="Move stock between branches to see it here."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="printer" ariaLabel="Print transfer challan" (pressed)="printChallan(row)" />
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit transfer ' + row.transferNo" (pressed)="openEdit(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete transfer" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + editing()!.transferNo : 'New stock transfer'"
        [subheading]="
          editing()
            ? 'Saving replaces the whole grid and re-posts its stock movements. The number stays the same.'
            : 'Units leave the source branch and arrive at the destination immediately.'
        "
      >
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-3">
            <ui-field label="Transfer date" for="st-date" [required]="true">
              <input id="st-date" type="date" class="ctl" [value]="transferDate()" (input)="transferDate.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="From branch" for="st-from" [required]="true">
              <ui-combobox
                inputId="st-from"
                [options]="state().branches"
                [labelOf]="nameOf"
                [keyOf]="idOf"
                [(value)]="fromBranchId"
                placeholder="Source"
              />
            </ui-field>
            <ui-field label="To branch" for="st-to" [required]="true" [error]="branchError()">
              <ui-combobox
                inputId="st-to"
                [options]="state().branches"
                [labelOf]="nameOf"
                [keyOf]="idOf"
                [(value)]="toBranchId"
                [invalid]="!!branchError()"
                placeholder="Destination"
              />
            </ui-field>
          </div>

          <div class="rounded-xl border border-line">
            <div class="border-b border-line bg-surface-2/50 p-3">
              <ui-combobox
                [options]="state().items"
                [labelOf]="itemLabel"
                [keyOf]="idOf"
                [subOf]="itemSub"
                [value]="null"
                [action]="true"
                (selected)="addItem($event)"
                ariaLabel="Add an item"
                placeholder="Search the catalogue to add an item…"
              />
            </div>
            @if (lines().length) {
              <table class="w-full text-left text-[13px]">
                <thead class="bg-surface-2/40">
                  <tr>
                    <th [class]="th">Item</th>
                    <th [class]="th + ' w-24 text-right'">Qty</th>
                    <th [class]="th">Note</th>
                    <th class="w-10 px-3 py-2"><span class="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (line of lines(); track line.key; let i = $index) {
                    <tr class="border-t border-line">
                      <td class="px-3 py-2 font-medium text-ink">{{ line.itemName }}</td>
                      <td class="px-3 py-2">
                        <ui-number-input
                          [integer]="true"
                          inputClass="ctl ctl-sm text-right"
                          [value]="line.quantity"
                          [ariaLabel]="'Quantity for ' + line.itemName"
                          (valueChange)="patch(line.key, { quantity: clamp($event, 0, 99999) })"
                        />
                      </td>
                      <td class="px-3 py-2">
                        <input
                          type="text"
                          class="ctl ctl-sm"
                          [value]="line.remarks"
                          [attr.aria-label]="'Note for ' + line.itemName"
                          (input)="patch(line.key, { remarks: $any($event.target).value })"
                        />
                      </td>
                      <td class="px-3 py-2 text-right">
                        <button
                          type="button"
                          class="grid size-7 place-items-center rounded-lg text-faint transition hover:bg-neg-soft hover:text-neg"
                          [attr.aria-label]="'Remove line ' + (i + 1)"
                          (click)="removeLine(line.key)"
                        >
                          <ui-icon name="trash" [size]="15" />
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <ui-empty title="No items on this transfer" message="Add at least one item to move." icon="box" />
            }
          </div>

          <ui-field label="Remarks" for="st-remarks">
            <input
              id="st-remarks"
              type="text"
              class="ctl"
              [value]="remarks()"
              (input)="remarks.set($any($event.target).value)"
              placeholder="Branch rebalancing…"
            />
          </ui-field>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!lines().length || !!branchError()" (pressed)="save()">
            {{ editing() ? 'Save changes' : 'Post transfer' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class StockTransfersPage {
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly clamp = clamp;
  protected readonly printChallan = printChallan;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly itemLabel = (row: Item) => row.name;
  protected readonly itemSub = (row: Item) => row.code;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<StockTransfer>((filter) => posApi.stockTransfers.search(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -60));
  protected readonly to = signal(today());
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    rows: this.store.rows,
    numberOf: (row) => row.transferNo,
    edit: (row) => this.openEdit(row),
    print: (row) => this.printChallan(row),
  });
  protected readonly editorOpen = signal(false);
  /** The saved transfer being edited, or null for a new one. */
  protected readonly editing = signal<StockTransfer | null>(null);
  protected readonly saving = signal(false);
  protected readonly transferDate = signal(today());
  protected readonly fromBranchId = signal<Key>(null);
  protected readonly toBranchId = signal<Key>(null);
  protected readonly remarks = signal('');
  protected readonly lines = signal<TransferLine[]>([]);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store
      .rows()
      .filter((row) =>
        needle ? `${row.transferNo} ${row.fromBranchName} ${row.toBranchName} ${row.remarks}`.toLowerCase().includes(needle) : true,
      );
  });

  protected readonly tiles = computed(() => [
    { label: 'Transfers', value: String(this.filtered().length) },
    { label: 'Units moved', value: String(sum(this.filtered(), (row) => row.totalQuantity ?? 0)) },
    { label: 'Lines', value: String(sum(this.filtered(), (row) => row.details.length)) },
  ]);

  protected readonly branchError = computed(() =>
    this.fromBranchId() && Number(this.fromBranchId()) === Number(this.toBranchId()) ? 'Pick a different destination branch.' : '',
  );

  constructor() {
    void lookups.ensure();
    effect(() => {
      this.from();
      this.to();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to() });
  }

  protected patch(key: string, changes: Partial<TransferLine>): void {
    this.lines.update((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  protected removeLine(key: string): void {
    this.lines.update((current) => current.filter((candidate) => candidate.key !== key));
  }

  protected openCreate(): void {
    const branches = this.state().branches;
    this.editing.set(null);
    this.transferDate.set(today());
    this.fromBranchId.set(branches[0]?.id ?? null);
    this.toBranchId.set(branches[1]?.id ?? null);
    this.remarks.set('');
    this.lines.set([]);
    this.editorOpen.set(true);
  }

  /** Opens a saved transfer with its full grid; `PUT` replaces every line. */
  protected openEdit(row: StockTransfer): void {
    this.editing.set(row);
    this.transferDate.set(row.transferDate.slice(0, 10));
    this.fromBranchId.set(row.fromBranchId);
    this.toBranchId.set(row.toBranchId);
    this.remarks.set(row.remarks ?? '');
    this.lines.set(
      row.details.map((line) => ({
        key: `tl-${lineSeed++}`,
        itemId: line.itemId,
        itemName: line.itemName ?? '',
        quantity: line.quantity,
        remarks: line.remarks ?? '',
      })),
    );
    this.editorOpen.set(true);
  }

  protected addItem(item: Item): void {
    const existing = this.lines().find((line) => line.itemId === item.id);
    if (existing) return this.patch(existing.key, { quantity: existing.quantity + 1 });
    this.lines.update((current) => [
      ...current,
      { key: `tl-${lineSeed++}`, itemId: item.id, itemName: item.name, quantity: 1, remarks: '' },
    ]);
  }

  protected async save(): Promise<void> {
    const details = this.lines().filter((line) => line.itemId && line.quantity > 0);
    if (!details.length || this.branchError()) return;
    this.saving.set(true);
    try {
      const payload = {
        transferDate: this.transferDate(),
        fromBranchId: Number(this.fromBranchId()),
        toBranchId: Number(this.toBranchId()),
        details: details.map((line) => ({ itemId: line.itemId, quantity: line.quantity, remarks: line.remarks })),
        remarks: this.remarks(),
        postBy: currentUserName(),
      };
      const editing = this.editing();
      const saved = editing
        ? await posApi.stockTransfers.update(editing.id, payload)
        : await posApi.stockTransfers.create(payload);
      this.editing.set(null);
      toast.success(
        editing ? 'Transfer updated' : 'Transfer posted',
        `${saved.transferNo} moved ${saved.totalQuantity ?? sum(details, (line) => line.quantity)} units.`,
      );
      this.editorOpen.set(false);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: StockTransfer): Promise<void> {
    if (!(await confirm.askDelete(`transfer ${row.transferNo}`))) return;
    try {
      await posApi.stockTransfers.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Transfer deleted', `${row.transferNo} was reversed.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Transfer: row.transferNo,
      Date: row.transferDate,
      From: row.fromBranchName,
      To: row.toBranchName,
      Lines: row.details.length,
      Units: row.totalQuantity,
      Remarks: row.remarks,
    }));
  }

  protected exportCsv(): void {
    downloadCsv('stock-transfers', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Stock transfers',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'stock-transfers',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Lines: sum(filtered, (row) => row.details.length),
            Units: sum(filtered, (row) => row.totalQuantity ?? 0),
          },
          emptyMessage: 'No transfers in this window.',
        },
      ],
    });
  }
}
