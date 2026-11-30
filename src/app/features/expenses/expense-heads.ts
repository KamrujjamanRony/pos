import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { textKey } from '@/lib/expenses';
import { downloadCsv, prettyDate } from '@/lib/format';
import { lookup, lookups } from '@/lib/lookups';
import type { ExpenseName, NamedEntity } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

interface HeadRow extends NamedEntity {
  names: ExpenseName[];
}

const COLUMNS: Column<HeadRow>[] = [
  {
    key: 'name',
    header: 'Expense head',
    value: (row) => row.name,
    kind: 'strong',
    sub: (row) =>
      row.names.length
        ? row.names
            .slice(0, 4)
            .map((expense) => expense.name)
            .join(', ') + (row.names.length > 4 ? ` +${row.names.length - 4} more` : '')
        : 'No expense names yet',
  },
  { key: 'count', header: 'Expense names', value: (row) => row.names.length, kind: 'number', align: 'right' },
  { key: 'postBy', header: 'Created by', value: (row) => row.postBy ?? '—', hideOnMobile: true },
  {
    key: 'updated',
    header: 'Last updated',
    value: (row) => row.lastUpdated ?? row.postDate ?? '',
    kind: 'date',
    align: 'right',
    hideOnMobile: true,
  },
];

/** The groups expenses are reported under — Utilities, Rent, Salaries… */
@Component({
  selector: 'app-expense-heads',
  imports: [RouterLink, UiButton, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="layers" title="Expense heads" subtitle="The groups expenses are reported under — utilities, rent, salaries, transport.">
        <a [class]="outlineLink" routerLink="/expenses/names">
          <ui-icon name="tag" [size]="16" />
          Expense names
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New head</ui-button>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-3">
        <ui-tile label="Expense heads" [value]="'' + rows().length" [index]="0" />
        <ui-tile label="Expense names" [value]="'' + names().length" [index]="1" />
        <ui-tile label="Heads with no names" [value]="'' + emptyHeads()" [index]="2" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a head"
        placeholder="Head or expense name…"
        (refresh)="refreshList()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [trackBy]="trackRow"
        [clickable]="true"
        (rowClick)="openEditor($event)"
        [initialSort]="{ key: 'name', direction: 'asc' }"
        emptyTitle="No expense heads yet"
        emptyMessage="Create a head such as Utilities or Rent, then register the expenses under it."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <a
            [class]="iconLink"
            routerLink="/expenses/names"
            [queryParams]="{ headId: row.id }"
            [attr.aria-label]="'Show the expense names under ' + row.name"
            title="Expense names"
          >
            <ui-icon name="list" [size]="16" />
          </a>
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + row.name" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + row.name" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="sm"
        [heading]="editing() ? 'Edit expense head' : 'New expense head'"
        subheading="Head names must be unique. Its expenses stay with it when it is renamed."
      >
        <form class="space-y-4" (submit)="save($event)">
          <ui-field label="Name" for="eh-name" [required]="true" [error]="nameError()" hint="Shown on the expense report and in every expense picker.">
            <input
              id="eh-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="name()"
              [attr.aria-invalid]="nameError() ? true : null"
              placeholder="e.g. Utilities"
              (input)="name.set($any($event.target).value)"
              (blur)="touched.set(true)"
            />
          </ui-field>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" (pressed)="save()">
            {{ editing() ? 'Save head' : 'Add head' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class ExpenseHeadsPage {
  private readonly router = inject(Router);
  protected readonly columns = COLUMNS;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly trackRow = (row: HeadRow) => row.id;
  protected readonly store = new ListStore<NamedEntity>(() => posApi.expenseHeads.search({}));
  protected readonly names = lookup('expenseNames');

  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<NamedEntity | null>(null);
  protected readonly name = signal('');
  protected readonly touched = signal(false);

  protected readonly rows = computed<HeadRow[]>(() =>
    this.store.rows().map((head) => ({ ...head, names: this.names().filter((expense) => expense.expenseHeadId === head.id) })),
  );
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.rows().filter(
      (row) => !needle || `${row.name} ${row.names.map((expense) => expense.name).join(' ')}`.toLowerCase().includes(needle),
    );
  });
  protected readonly emptyHeads = computed(() => this.rows().filter((row) => !row.names.length).length);
  private readonly duplicate = computed(() =>
    this.rows().some((row) => row.id !== this.editing()?.id && textKey(row.name) === textKey(this.name())),
  );
  protected readonly nameError = computed(() =>
    this.touched() && !this.name().trim() ? 'A name is required.' : this.duplicate() ? 'Another head already has this name.' : '',
  );

  constructor() {
    void this.store.load();
    // The name counts must be current, not whatever the session cached at sign-in.
    void lookups.refresh('expenseNames').catch(() => undefined);
  }

  protected refreshList(): void {
    void this.store.load();
    void lookups.refresh('expenseNames').catch(() => undefined);
  }

  protected openEditor(row: NamedEntity | null): void {
    this.editing.set(row);
    this.name.set(row?.name ?? '');
    this.touched.set(false);
    this.editorOpen.set(true);
  }

  private refresh(): void {
    void this.store.load();
    void lookups.refresh('expenseHeads').catch(() => undefined);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    if (!this.name().trim() || this.duplicate()) return;
    this.saving.set(true);
    const payload = { name: this.name().trim().replace(/\s+/g, ' '), postBy: currentUserName() };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.expenseHeads.update(editing.id, payload);
        toast.success('Head saved', `${payload.name} was updated.`);
      } else {
        await posApi.expenseHeads.create(payload);
        toast.success('Head added', `Add the expenses that belong under ${payload.name} next.`);
      }
      this.editorOpen.set(false);
      this.refresh();
    } catch {
      /* surfaced by the transport — e.g. a name already taken */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: HeadRow): Promise<void> {
    if (row.names.length) {
      // The server refuses while names point at the head; say so before asking.
      const open = await confirm.ask({
        title: `“${row.name}” still has ${row.names.length} expense name${row.names.length === 1 ? '' : 's'}`,
        message: 'Move them to another head or delete them first, then delete the head.',
        confirmLabel: 'Show its names',
      });
      if (open) void this.router.navigate(['/expenses/names'], { queryParams: { headId: row.id } });
      return;
    }
    if (!(await confirm.askDelete(`expense head “${row.name}”`))) return;
    try {
      await posApi.expenseHeads.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Head deleted', `${row.name} was removed.`);
      void lookups.refresh('expenseHeads').catch(() => undefined);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      'Expense head': row.name,
      'Expense names': row.names.length,
      Expenses: row.names.map((expense) => expense.name).join(', '),
      'Created by': row.postBy ?? '',
      'Last updated': prettyDate(row.lastUpdated ?? row.postDate),
    }));
  }

  protected exportCsv(): void {
    downloadCsv('expense-heads', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Expense heads',
      subtitle: `${filtered.length} of ${this.rows().length} heads`,
      filename: 'expense-heads',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [
        { label: 'Heads', value: String(filtered.length) },
        { label: 'Expense names', value: String(filtered.reduce((total, row) => total + row.names.length, 0)) },
      ],
      sections: [{ rows: this.reportRows(), emptyMessage: 'No expense heads recorded yet.' }],
    });
  }
}
