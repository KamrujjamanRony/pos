import { Component, computed, signal } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { downloadCsv } from '@/lib/format';
import type { MenuItem, PermissionKey } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';
import { MENUS, menuNamed, type MenuName } from '@/lib/permissions';

const ALL_PERMISSIONS: PermissionKey[] = ['view', 'create', 'edit', 'delete'];
/** `/Sales/Invoices/` and `/sales/invoices` are the same screen. */
/** The API has no ordering field, so registration order (the id) is the order. */
const byId = (a: MenuItem, b: MenuItem) => a.id - b.id;

/** Everything the Menu endpoints accept on create and update. */
type MenuPayload = Pick<MenuItem, 'menuName' | 'parentMenuId' | 'url' | 'icon' | 'isActive' | 'permissionsKey'> & { postBy: string };

const COLUMNS = (nameOfMenu: (id: number) => string): Column<MenuItem>[] => [
  {
    key: 'menuName',
    header: 'Menu',
    value: (row) => row.menuName,
    kind: 'strong',
    sub: (row) => (row.parentMenuId ? `Under ${nameOfMenu(row.parentMenuId)}` : 'Top level'),
  },
  { key: 'url', header: 'URL', value: (row) => row.url, kind: 'mono' },
  {
    key: 'isActive',
    header: 'Status',
    value: (row) => (row.isActive ? 'Active' : 'Inactive'),
    kind: 'badge',
    tone: (row) => (row.isActive ? 'pos' : 'neutral'),
  },
  { key: 'permissionsKey', header: 'Permissions', value: (row) => (row.permissionsKey ?? []).join(', ') || '—', hideOnMobile: true },
];

@Component({
  selector: 'app-menus',
  imports: [UiButton, UiCombobox, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="list" title="Menu registry" subtitle="The screens the API knows about — the source for user permissions.">
        <ui-button can="create" variant="outline" icon="layers" [loading]="syncing()" [disabled]="store.loading()" (pressed)="registerAppScreens()">
          Register API menus
        </ui-button>
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New menu</ui-button>
      </ui-page-header>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a menu"
        placeholder="Name or URL…"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <ui-table
          [rows]="filtered()"
          [columns]="columns()"
          [loading]="store.loading()"
          [error]="store.error()"
          [pageSize]="15"
          emptyTitle="No menus registered"
          emptyMessage="Use “Register API menus” to add every menu the API checks in one go."
          [actions]="actions"
        />
        <ng-template #actions let-row>
          <div class="flex justify-end gap-1">
            <ui-button can="edit" variant="ghost" size="icon" icon="edit" [ariaLabel]="'Edit ' + row.menuName" (pressed)="openEditor(row)" />
            <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + row.menuName" (pressed)="remove(row)" />
          </div>
        </ng-template>

        <div class="surface-card h-fit p-4">
          <h2 class="text-[13px] font-semibold text-ink">Tree preview</h2>
          <p class="mt-0.5 text-[12px] text-muted">How the registry nests, by parent.</p>
          <ul class="mt-3 space-y-1.5">
            @for (root of tree(); track root.id) {
              @let children = childrenOf(root.id);
              <li>
                <div class="flex items-center gap-2 rounded-lg bg-surface-2/60 px-2.5 py-2">
                  <ui-icon name="chevronRight" [size]="13" class="text-faint" />
                  <span class="flex-1 truncate text-[13px] font-medium text-ink">{{ root.menuName }}</span>
                  @if (children.length > 0) {
                    <span class="num text-[11px] text-faint">{{ children.length }}</span>
                  }
                  @if (!root.isActive) {
                    <span class="text-[10.5px] font-semibold text-warn">off</span>
                  }
                </div>
                @if (children.length > 0) {
                  <ul class="mt-1 ml-4 space-y-1 border-l border-line pl-3">
                    @for (child of children; track child.id) {
                      <li [class]="'truncate py-1 text-[12.5px] ' + (child.isActive ? 'text-muted' : 'text-faint line-through')">
                        {{ child.menuName }}
                      </li>
                    }
                  </ul>
                }
              </li>
            } @empty {
              <li class="py-6 text-center text-[12.5px] text-faint">Nothing registered yet.</li>
            }
          </ul>
        </div>
      </div>

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit menu' : 'Register menu'"
        subheading="Menu names and URLs must match the routes the app actually serves."
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <ui-field label="Menu name" for="m-name" [required]="true">
            <input id="m-name" data-autofocus type="text" class="ctl" [value]="menuName()" (input)="menuName.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="URL" for="m-url" [required]="true" hint="A route such as /sales/invoices, or #group for a parent.">
            <input id="m-url" type="text" class="ctl" placeholder="/sales/invoices" [value]="url()" (input)="url.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Parent" for="m-parent" hint="Leave empty for a top-level entry.">
            <ui-combobox
              inputId="m-parent"
              [options]="parentOptions()"
              [labelOf]="menuLabel"
              [keyOf]="idOf"
              [(value)]="parentId"
              placeholder="Top level"
            />
          </ui-field>
          <ui-field label="Icon" for="m-icon">
            <input id="m-icon" type="text" class="ctl" placeholder="cart" [value]="icon()" (input)="icon.set($any($event.target).value)" />
          </ui-field>
          <ui-field label="Status" for="m-active" hint="Inactive menus are hidden from every user.">
            <select id="m-active" class="ctl" [value]="isActive() ? 'true' : 'false'" (change)="isActive.set($any($event.target).value === 'true')">
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </ui-field>
          <fieldset>
            <legend class="mb-1.5 text-[12.5px] font-medium text-muted">Permission keys</legend>
            <div class="flex flex-wrap gap-1.5 pt-1">
              @for (permission of allPermissions; track permission) {
                @let on = permissionsKey().includes(permission);
                <button
                  type="button"
                  [class]="
                    'rounded-full px-3 py-1.5 text-[12px] font-semibold capitalize transition-colors ' +
                    (on ? 'bg-fill-brand text-white' : 'bg-surface-2 text-muted hover:text-ink')
                  "
                  [attr.aria-pressed]="on"
                  (click)="togglePermission(permission)"
                >
                  {{ permission }}
                </button>
              }
            </div>
          </fieldset>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!menuName().trim() || !url().trim()" (pressed)="save()">
            {{ editing() ? 'Save menu' : 'Register menu' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class MenusPage {
  protected readonly allPermissions = ALL_PERMISSIONS;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly menuLabel = (row: MenuItem) => row.menuName;

  protected readonly store = new ListStore<MenuItem>(() => posApi.menus.search({}));
  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly syncing = signal(false);
  protected readonly editing = signal<MenuItem | null>(null);
  protected readonly menuName = signal('');
  protected readonly url = signal('');
  protected readonly icon = signal('');
  protected readonly isActive = signal(true);
  protected readonly parentId = signal<number | string | null>(null);
  protected readonly permissionsKey = signal<PermissionKey[]>(['view']);

  private readonly rows = computed(() => [...this.store.rows()].sort(byId));
  private readonly nameOfMenu = (id: number) => this.rows().find((row) => row.id === id)?.menuName ?? '—';
  protected readonly tree = computed(() => this.rows().filter((row) => !row.parentMenuId));
  protected readonly parentOptions = computed(() => this.rows().filter((row) => row.id !== this.editing()?.id && !row.parentMenuId));
  private readonly inactive = computed(() => this.rows().filter((row) => !row.isActive));
  protected readonly columns = computed(() => {
    this.rows();
    return COLUMNS(this.nameOfMenu);
  });

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.rows().filter((row) => (needle ? `${row.menuName} ${row.url}`.toLowerCase().includes(needle) : true));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    void this.store.load();
  }

  protected childrenOf(id: number): MenuItem[] {
    return this.rows().filter((row) => row.parentMenuId === id);
  }

  protected togglePermission(permission: PermissionKey): void {
    this.permissionsKey.update((keys) => (keys.includes(permission) ? keys.filter((key) => key !== permission) : [...keys, permission]));
  }

  protected openEditor(row: MenuItem | null): void {
    this.editing.set(row);
    this.menuName.set(row?.menuName ?? '');
    this.url.set(row?.url ?? '');
    this.icon.set(row?.icon ?? '');
    this.isActive.set(row?.isActive ?? true);
    this.parentId.set(row?.parentMenuId ?? null);
    this.permissionsKey.set([...(row?.permissionsKey ?? ['view'])]);
    this.editorOpen.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const parentId = this.parentId();
    const editing = this.editing();
    const payload: MenuPayload = {
      menuName: this.menuName().trim(),
      parentMenuId: parentId === null ? null : Number(parentId),
      url: this.url().trim(),
      icon: this.icon().trim(),
      isActive: this.isActive(),
      permissionsKey: this.permissionsKey(),
      postBy: currentUserName(),
    };
    try {
      if (editing) await posApi.menus.update(editing.id, { id: editing.id, ...payload });
      else await posApi.menus.create(payload);
      toast.success('Menu saved', `${payload.menuName} is registered.`);
      this.editorOpen.set(false);
      this.load();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Registers any of the API's own menus (`MENUS`, the permission keys its
   * write endpoints check) the registry is missing — parents first, children
   * beneath them — with all four permission keys, and switches on any
   * registered menu left inactive. Names must match exactly, or no grant applies.
   */
  protected async registerAppScreens(): Promise<void> {
    const rows = this.rows();
    const inactive = this.inactive();
    const byName = new Map(rows.map((row) => [menuNamed(row.menuName), row] as const).filter(([name]) => !!name));
    const missing = (Object.keys(MENUS) as MenuName[]).filter((name) => !byName.has(name));
    if (!missing.length && !inactive.length) {
      return void toast.info('Registry is complete', 'Every API menu is registered and active.');
    }
    const parts = [
      missing.length ? `register ${missing.length} menu${missing.length === 1 ? '' : 's'}` : '',
      inactive.length ? `activate ${inactive.length} inactive menu${inactive.length === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    const go = await confirm.ask({
      title: `${parts.join(' and ').replace(/^./, (c) => c.toUpperCase())}?`,
      message: 'New menus get view, create, edit and delete. Nothing already registered is renamed or removed.',
      confirmLabel: 'Register',
    });
    if (!go) return;

    this.syncing.set(true);
    let added = 0;
    let activated = 0;
    try {
      for (const row of inactive) {
        await posApi.menus.update(row.id, { ...row, isActive: true, postBy: currentUserName() });
        activated++;
      }
      // Parents (null) sort before children so a child can find its parent's id.
      for (const name of [...missing].sort((x, y) => Number(MENUS[x] !== null) - Number(MENUS[y] !== null))) {
        const parent = MENUS[name];
        const parentMenuId = parent ? Number(byName.get(parent)?.id) || null : null;
        const created = await posApi.menus.create({
          menuName: name,
          url: `/${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          icon: '',
          parentMenuId,
          isActive: true,
          permissionsKey: ALL_PERMISSIONS,
          postBy: currentUserName(),
        });
        if (created && typeof created === 'object') byName.set(name, created);
        added++;
      }
      toast.success(
        'Registry updated',
        [added ? `${added} added` : '', activated ? `${activated} activated` : ''].filter(Boolean).join(', ') +
          '. Grant them under Users & access.',
      );
    } catch {
      if (added || activated) toast.warn('Partly done', `${added} added and ${activated} activated before the error.`);
    } finally {
      this.syncing.set(false);
      this.load();
    }
  }

  protected async remove(row: MenuItem): Promise<void> {
    if (!(await confirm.askDelete(`menu “${row.menuName}”`))) return;
    try {
      await posApi.menus.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Menu deleted', `${row.menuName} was removed from the registry.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Menu: row.menuName,
      Parent: row.parentMenuId ? this.nameOfMenu(row.parentMenuId) : '',
      URL: row.url,
      Icon: row.icon,
      Status: row.isActive ? 'Active' : 'Inactive',
      Permissions: (row.permissionsKey ?? []).join(' '),
    }));
  }

  protected exportCsv(): void {
    downloadCsv('menus', this.reportRows());
  }

  protected printReport(): void {
    print.report({
      title: 'Menu registry',
      subtitle: 'Every screen the app can grant access to',
      filename: 'menus',
      landscape: true,
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [
        { label: 'Menus registered', value: String(this.filtered().length) },
        { label: 'Top level', value: String(this.tree().length) },
        { label: 'Inactive', value: String(this.inactive().length) },
      ],
      sections: [{ rows: this.reportRows(), emptyMessage: 'Nothing registered yet.' }],
    });
  }
}
