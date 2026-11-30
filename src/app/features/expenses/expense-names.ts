import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { textKey } from '@/lib/expenses';
import { downloadCsv, prettyDate } from '@/lib/format';
import { lookup, lookups, nameById } from '@/lib/lookups';
import type { ExpenseName, NamedEntity } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

type Key = number | string | null;

interface NameDraft {
  expenseHeadId: number | null;
  name: string;
  remarks: string;
}

/** The expenses money is paid out for, each filed under a head. */
@Component({
  selector: 'app-expense-names',
  imports: [RouterLink, UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="tag"
        title="Expense names"
        subtitle="What money is paid out for. Pick one on a withdrawal and the expense report files it under its head."
      >
        <a [class]="outlineLink" routerLink="/expenses/heads">
          <ui-icon name="layers" [size]="16" />
          Expense heads
        </a>
        <a [class]="outlineLink" routerLink="/cash/deposits" [queryParams]="{ new: 'Withdrawal' }">
          <ui-icon name="arrowUpRight" [size]="16" />
          Record expense
        </a>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New expense</ui-button>
      </ui-page-header>

      <div class="grid gap-3 sm:grid-cols-3">
        <ui-tile [label]="selectedHead() ? 'Under ' + selectedHead()!.name : 'Expense names'" [value]="'' + filtered().length" [index]="0" />
        <ui-tile label="Expense heads" [value]="'' + heads().length" [index]="1" />
        <ui-tile label="Heads in use" [value]="'' + headsInUse()" [index]="2" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find an expense"
        placeholder="Expense, head or remarks…"
        (refresh)="refresh()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-56">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="en-head">Head</label>
          <ui-combobox
            inputId="en-head"
            [options]="heads()"
            [labelOf]="headLabel"
            [keyOf]="idOf"
            [(value)]="headFilter"
            placeholder="All heads"
          />
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        [trackBy]="trackRow"
        [clickable]="true"
        (rowClick)="openEditor($event)"
        [initialSort]="{ key: 'name', direction: 'asc' }"
        [emptyTitle]="selectedHead() ? 'Nothing under ' + selectedHead()!.name + ' yet' : 'No expense names yet'"
        emptyMessage="Register the bills and costs you pay regularly — electricity, rent, fuel — so withdrawals can be filed against them."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + row.name" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + row.name" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit expense' : 'New expense'"
        subheading="Names must be unique within a head. An expense already in use cannot be deleted."
      >
        <form class="grid gap-4 sm:grid-cols-2" (submit)="save($event)">
          <ui-field label="Expense head" for="en-edit-head" [required]="true" [error]="headError()" class="sm:col-span-2">
            <div class="flex gap-2">
              <div class="min-w-0 flex-1">
                <ui-combobox
                  inputId="en-edit-head"
                  [options]="heads()"
                  [labelOf]="headLabel"
                  [keyOf]="idOf"
                  [value]="draft().expenseHeadId"
                  (valueChange)="set('expenseHeadId', $event === null ? null : +$event)"
                  placeholder="Utilities, rent, salaries…"
                  [invalid]="!!headError()"
                />
              </div>
              <ui-button can="create" canMenu="Expense Head" variant="outline" icon="plus" ariaLabel="Add a new expense head" (pressed)="openQuick()">New</ui-button>
            </div>
          </ui-field>
          <ui-field label="Expense name" for="en-name" [required]="true" [error]="nameError()" class="sm:col-span-2">
            <input
              id="en-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="draft().name"
              [attr.aria-invalid]="nameError() ? true : null"
              placeholder="e.g. Electricity Bill"
              (input)="set('name', $any($event.target).value)"
              (blur)="touched.set(true)"
            />
          </ui-field>
          <ui-field label="Remarks" for="en-remarks" class="sm:col-span-2" hint="Account number, provider, billing cycle…">
            <input id="en-remarks" type="text" class="ctl" [value]="draft().remarks" (input)="set('remarks', $any($event.target).value)" />
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" (pressed)="save()">
            {{ editing() ? 'Save expense' : 'Add expense' }}
          </ui-button>
        </div>
      </ui-modal>

      <ui-modal [(open)]="quickOpen" size="sm" heading="New expense head" subheading="Heads can be renamed later under Expense heads.">
        <form class="space-y-4" (submit)="quickAdd($event)">
          <ui-field label="Name" for="en-quick-name" [required]="true">
            <input
              id="en-quick-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="quickName()"
              placeholder="e.g. Utilities"
              (input)="quickName.set($any($event.target).value)"
            />
          </ui-field>
          <button type="submit" hidden></button>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="quickOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="quickSaving()" [disabled]="!quickName().trim()" (pressed)="quickAdd()">
            Add head
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class ExpenseNamesPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly headLabel = (row: NamedEntity) => row.name;
  protected readonly trackRow = (row: ExpenseName) => row.id;
  protected readonly heads = lookup('expenseHeads');
  protected readonly store = new ListStore<ExpenseName>(() => posApi.expenseNames.search({}));

  protected readonly search = signal('');
  protected readonly headFilter = signal<Key>(Number(this.route.snapshot.queryParamMap.get('headId')) || null);

  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<ExpenseName | null>(null);
  protected readonly draft = signal<NameDraft>({ expenseHeadId: null, name: '', remarks: '' });
  protected readonly touched = signal(false);

  protected readonly quickOpen = signal(false);
  protected readonly quickName = signal('');
  protected readonly quickSaving = signal(false);

  private readonly headOf = (row: ExpenseName) => row.expenseHeadName || nameById(this.heads(), row.expenseHeadId);

  protected readonly columns = computed<Column<ExpenseName>[]>(() => {
    this.heads();
    return [
      { key: 'name', header: 'Expense', value: (row) => row.name, kind: 'strong', sub: (row) => row.remarks },
      { key: 'head', header: 'Head', value: (row) => this.headOf(row), kind: 'badge', tone: () => 'brand' },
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
  });

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const headFilter = this.headFilter();
    this.heads();
    return this.store
      .rows()
      .filter(
        (row) =>
          (headFilter === null || row.expenseHeadId === Number(headFilter)) &&
          (!needle || `${row.name} ${row.remarks} ${this.headOf(row)}`.toLowerCase().includes(needle)),
      );
  });

  private readonly duplicate = computed(() => {
    const draft = this.draft();
    return this.store
      .rows()
      .some((row) => row.id !== this.editing()?.id && row.expenseHeadId === draft.expenseHeadId && textKey(row.name) === textKey(draft.name));
  });
  protected readonly headError = computed(() =>
    this.touched() && this.draft().expenseHeadId === null ? 'Choose the head this expense belongs under.' : '',
  );
  protected readonly nameError = computed(() =>
    this.touched() && !this.draft().name.trim()
      ? 'A name is required.'
      : this.duplicate()
        ? 'This head already has an expense with this name.'
        : '',
  );
  protected readonly selectedHead = computed(() => this.heads().find((head) => head.id === Number(this.headFilter())));
  protected readonly headsInUse = computed(() => new Set(this.store.rows().map((row) => row.expenseHeadId)).size);

  constructor() {
    void this.store.load();
    void lookups.refresh('expenseHeads').catch(() => undefined);
  }

  protected set<K extends keyof NameDraft>(key: K, value: NameDraft[K]): void {
    this.draft.update((current) => ({ ...current, [key]: value }));
  }

  protected openEditor(row: ExpenseName | null): void {
    const heads = this.heads();
    const headFilter = this.headFilter();
    this.editing.set(row);
    this.touched.set(false);
    this.draft.set(
      row
        ? { expenseHeadId: row.expenseHeadId, name: row.name, remarks: row.remarks ?? '' }
        : { expenseHeadId: headFilter === null ? (heads.length === 1 ? heads[0].id : null) : Number(headFilter), name: '', remarks: '' },
    );
    this.editorOpen.set(true);
  }

  protected refresh(): void {
    void this.store.load();
    void lookups.refresh('expenseNames').catch(() => undefined);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    const draft = this.draft();
    if (draft.expenseHeadId === null || !draft.name.trim() || this.duplicate()) return;
    this.saving.set(true);
    const payload = {
      expenseHeadId: draft.expenseHeadId,
      // One spacing per name, so typed particulars match it on the expense report.
      name: draft.name.trim().replace(/\s+/g, ' '),
      remarks: draft.remarks.trim(),
      postBy: currentUserName(),
    };
    const editing = this.editing();
    try {
      if (editing) {
        await posApi.expenseNames.update(editing.id, payload);
        toast.success('Expense saved', `${payload.name} was updated.`);
      } else {
        await posApi.expenseNames.create(payload);
        toast.success('Expense added', `${payload.name} can now be picked on withdrawals.`);
      }
      this.editorOpen.set(false);
      this.refresh();
    } catch {
      /* surfaced by the transport — e.g. "already exists under this Expense Head" */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: ExpenseName): Promise<void> {
    if (!(await confirm.askDelete(`expense “${row.name}”`))) return;
    try {
      await posApi.expenseNames.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Expense deleted', `${row.name} was removed.`);
      void lookups.refresh('expenseNames').catch(() => undefined);
    } catch {
      // An expense already in use cannot be deleted; the API says so and the toast shows it.
    }
  }

  protected openQuick(): void {
    this.quickName.set('');
    this.quickOpen.set(true);
  }

  protected async quickAdd(event?: Event): Promise<void> {
    event?.preventDefault();
    const name = this.quickName().trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (this.heads().some((head) => textKey(head.name) === textKey(name))) {
      return void toast.warn('Already on file', `${name} is already an expense head.`);
    }
    this.quickSaving.set(true);
    try {
      const created = await posApi.expenseHeads.create({ name, postBy: currentUserName() });
      await lookups.refresh('expenseHeads');
      const id = created?.id ?? lookups.get().expenseHeads.find((head) => head.name === name)?.id ?? null;
      this.set('expenseHeadId', id);
      this.quickOpen.set(false);
      toast.success('Head added', `${name} is ready to use.`);
    } catch {
      /* surfaced by the transport */
    } finally {
      this.quickSaving.set(false);
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Expense: row.name,
      Head: this.headOf(row),
      Remarks: row.remarks,
      'Created by': row.postBy ?? '',
      'Last updated': prettyDate(row.lastUpdated ?? row.postDate),
    }));
  }

  protected exportCsv(): void {
    downloadCsv('expense-names', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Expense names',
      subtitle: `${this.filtered().length} of ${this.store.rows().length} expenses`,
      filename: 'expense-names',
      filters: [
        { label: 'Head', value: this.selectedHead()?.name ?? 'All heads' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [{ label: 'Expenses', value: String(this.filtered().length) }],
      sections: [{ rows: this.reportRows(), emptyMessage: 'No expense names match these filters.' }],
    });
  }
}
