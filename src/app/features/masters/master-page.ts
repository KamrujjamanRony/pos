import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { downloadCsv, matches, prettyDate } from '@/lib/format';
import { lookups } from '@/lib/lookups';
import type { NamedEntity } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import type { IconName } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

/** Which `posApi` resource a master route is bound to. */
export type MasterResource = 'branches' | 'couriers' | 'departments';

export interface MasterConfig {
  resource: MasterResource;
  title: string;
  singular: string;
  subtitle: string;
  icon: IconName;
}

const COLUMNS: Column<NamedEntity>[] = [
  { key: 'name', header: 'Name', value: (row) => row.name, kind: 'strong' },
  { key: 'postBy', header: 'Created by', value: (row) => row.postBy ?? '—', hideOnMobile: true },
  {
    key: 'postDate',
    header: 'Created',
    value: (row) => row.postDate ?? '',
    kind: 'date',
    align: 'right',
    hideOnMobile: true,
  },
];

/**
 * One screen for the "name only" endpoints that have a route of their own —
 * Branch, CourierName and Department. The route says which resource it edits.
 */
@Component({
  selector: 'app-master-page',
  imports: [UiButton, UiFilterBar, UiModal, UiField, UiPageHeader, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header [icon]="config().icon" [title]="config().title" [subtitle]="config().subtitle">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New {{ config().singular }}</ui-button>
      </ui-page-header>

      <ui-filter-bar
        [(search)]="search"
        [searchLabel]="'Find a ' + config().singular"
        [placeholder]="'Search ' + config().title.toLowerCase() + '…'"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [emptyTitle]="'No ' + config().title.toLowerCase() + ' yet'"
        [emptyMessage]="'Create the first ' + config().singular + ' to start using it in documents.'"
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
        size="sm"
        [heading]="(editing() ? 'Edit ' : 'New ') + config().singular"
        [subheading]="config().subtitle"
      >
        <form class="space-y-4" (submit)="save($event)">
          <ui-field
            label="Name"
            for="master-name"
            [required]="true"
            [error]="nameError()"
            hint="Shown in every picker that references this list."
          >
            <input
              id="master-name"
              data-autofocus
              type="text"
              class="ctl"
              [value]="name()"
              [attr.aria-invalid]="nameError() ? true : null"
              [placeholder]="'e.g. ' + config().singular"
              (input)="name.set($any($event.target).value)"
              (blur)="touched.set(true)"
            />
          </ui-field>
        </form>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" (pressed)="save()">
            {{ editing() ? 'Save changes' : 'Create' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class MasterPage {
  readonly config = input.required<MasterConfig>();

  protected readonly columns = COLUMNS;
  private readonly endpoint = computed(() => posApi[this.config().resource]);
  protected readonly store = new ListStore<NamedEntity>(() => this.endpoint().search({}));

  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<NamedEntity | null>(null);
  protected readonly name = signal('');
  protected readonly touched = signal(false);

  protected readonly filtered = computed(() => this.store.rows().filter((row) => matches(row.name, this.search())));
  protected readonly nameError = computed(() => (this.touched() && !this.name().trim() ? 'A name is required.' : ''));

  constructor() {
    effect(() => {
      this.config().resource;
      untracked(() => void this.load());
    });
  }

  protected load(): void {
    void this.store.load();
  }

  protected openEditor(row: NamedEntity | null): void {
    this.editing.set(row);
    this.name.set(row?.name ?? '');
    this.touched.set(false);
    this.editorOpen.set(true);
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    if (!this.name().trim()) return;
    this.saving.set(true);
    const payload = { name: this.name().trim(), postBy: currentUserName() };
    const editing = this.editing();
    try {
      if (editing) {
        await this.endpoint().update(editing.id, payload);
        toast.success('Saved', `${payload.name} was updated.`);
      } else {
        await this.endpoint().create(payload);
        toast.success('Created', `${payload.name} was added.`);
      }
      this.editorOpen.set(false);
      this.load();
      void lookups.refresh(this.config().resource);
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(row: NamedEntity): Promise<void> {
    if (!(await confirm.askDelete(`“${row.name}”`))) return;
    try {
      await this.endpoint().remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Deleted', `${row.name} was removed.`);
      void lookups.refresh(this.config().resource);
    } catch {
      /* surfaced by the transport */
    }
  }

  private slug(): string {
    return this.config().title.toLowerCase().replace(/\s+/g, '-');
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Name: row.name,
      'Created by': row.postBy ?? '',
      Created: prettyDate(row.postDate),
    }));
  }

  protected exportCsv(): void {
    downloadCsv(this.slug(), this.reportRows());
  }

  protected printReport(): void {
    const config = this.config();
    print.report({
      title: config.title,
      subtitle: config.subtitle,
      filename: this.slug(),
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [{ label: 'Records', value: String(this.filtered().length) }],
      sections: [{ rows: this.reportRows(), emptyMessage: `No ${config.title.toLowerCase()} recorded yet.` }],
    });
  }
}
