import { Component, computed, effect, input, output, signal } from '@angular/core';
import { confirm } from '@/lib/confirm';
import { downloadCsv, prettyDate } from '@/lib/format';
import type { AppUser, MenuPermissionNode, PermissionKey } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiField, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';

/* The permission tree is nested; these keep every edit pure and recursive. */
const walk = (nodes: readonly MenuPermissionNode[] = []): MenuPermissionNode[] =>
  nodes.flatMap((node) => [node, ...walk(node.children)]);

const mapTree = (nodes: readonly MenuPermissionNode[], change: (node: MenuPermissionNode) => MenuPermissionNode): MenuPermissionNode[] =>
  nodes.map((node) => change({ ...node, children: mapTree(node.children ?? [], change) }));

/** Every flag on or off; a node keeps its own list of keys. */
const setAll = (node: MenuPermissionNode, selected: boolean): MenuPermissionNode => ({
  ...node,
  isSelected: selected,
  permissionsKey: (node.permissionsKey ?? []).map((flag) => ({ ...flag, isSelected: selected })),
  children: (node.children ?? []).map((child) => setAll(child, selected)),
});

/** A parent is selected while any of its children is. */
const settleParents = (nodes: readonly MenuPermissionNode[]): MenuPermissionNode[] =>
  nodes.map((node) => {
    const children = settleParents(node.children ?? []);
    return children.length ? { ...node, children, isSelected: children.some((child) => child.isSelected) } : node;
  });

/** Screens granted: the ticked menus with no children. */
const grantedCount = (nodes: readonly MenuPermissionNode[] | null | undefined) =>
  walk(nodes ?? []).filter((node) => node.isSelected && !node.children?.length).length;

/** `screens(row)` is the user's count, or `undefined` while it is still being read. */
const COLUMNS = (screens: (row: AppUser) => number | undefined): Column<AppUser>[] => [
  {
    key: 'userName',
    header: 'Username',
    value: (row) => row.userName,
    kind: 'strong',
    sub: (row) => {
      const count = screens(row);
      return count === undefined ? null : `${count} screen${count === 1 ? '' : 's'} granted`;
    },
  },
  {
    key: 'isActive',
    header: 'Status',
    value: (row) => (row.isActive ? 'Active' : 'Suspended'),
    kind: 'badge',
    tone: (row) => (row.isActive ? 'pos' : 'neutral'),
  },
  { key: 'postBy', header: 'Created by', value: (row) => row.postBy ?? '—', hideOnMobile: true },
  { key: 'postDate', header: 'Created', value: (row) => row.postDate ?? '', kind: 'date', align: 'right', hideOnMobile: true },
];

/** One menu in the access editor: its tick box and a chip per permission key. */
@Component({
  selector: 'app-permission-row',
  template: `
    <div class="flex flex-wrap items-center gap-3">
      <label class="flex min-w-44 flex-1 cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          class="size-4 accent-[var(--c-brand)]"
          [checked]="node().isSelected"
          (change)="toggled.emit({ menuId: node().id, checked: $any($event.target).checked })"
        />
        <span [class]="'text-[13.5px] text-ink ' + (group() ? 'font-semibold' : 'font-medium')">{{ node().menuName }}</span>
      </label>
      @if (!group()) {
        <div class="flex flex-wrap gap-1.5">
          @for (flag of node().permissionsKey; track flag.permission) {
            <button
              type="button"
              [class]="
                'rounded-full px-2.5 py-1 text-[11.5px] font-semibold capitalize transition-colors ' +
                (flag.isSelected ? 'bg-fill-brand text-white ' : 'bg-surface-2 text-muted hover:text-ink ') +
                (node().isSelected ? '' : 'opacity-40')
              "
              [disabled]="!node().isSelected"
              [attr.aria-pressed]="flag.isSelected"
              [attr.aria-label]="flag.permission + ' on ' + node().menuName"
              (click)="permission.emit({ menuId: node().id, permission: flag.permission })"
            >
              {{ flag.permission }}
            </button>
          }
        </div>
      }
    </div>
  `,
})
export class PermissionRow {
  readonly node = input.required<MenuPermissionNode>();
  readonly toggled = output<{ menuId: number; checked: boolean }>();
  readonly permission = output<{ menuId: number; permission: PermissionKey }>();
  protected readonly group = computed(() => (this.node().children?.length ?? 0) > 0);
}

@Component({
  selector: 'app-users',
  imports: [PermissionRow, UiButton, UiFilterBar, UiIcon, UiModal, UiField, UiPageHeader, UiSkeleton, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="key" title="Users & access" subtitle="Who can sign in, and which screens and actions they get.">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New user</ui-button>
      </ui-page-header>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find a user"
        placeholder="Username…"
        (refresh)="load()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      />

      <ui-table
        [rows]="filtered()"
        [columns]="columns()"
        [loading]="store.loading()"
        [error]="store.error()"
        emptyTitle="No users yet"
        emptyMessage="Create an operator account to get someone on the till."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit user" (pressed)="openEditor(row)" />
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete user" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit ' + userName() : 'New user'"
        subheading="Tick a screen to grant it, then choose what they can do there."
      >
        <div class="space-y-5">
          <div class="grid gap-4 sm:grid-cols-3">
            <ui-field label="Username" for="u-name" [required]="true">
              <input id="u-name" data-autofocus type="text" class="ctl" [value]="userName()" (input)="userName.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Password" for="u-password" [hint]="editing() ? 'Leave blank to keep the current password.' : 'At least 8 characters.'">
              <input
                id="u-password"
                type="password"
                class="ctl"
                autocomplete="new-password"
                [value]="password()"
                (input)="password.set($any($event.target).value)"
              />
            </ui-field>
            <ui-field label="Status" for="u-active">
              <select id="u-active" class="ctl" [value]="isActive() ? 'true' : 'false'" (change)="isActive.set($any($event.target).value === 'true')">
                <option value="true">Active</option>
                <option value="false">Suspended</option>
              </select>
            </ui-field>
          </div>

          <div class="overflow-hidden rounded-xl border border-line">
            <div class="flex items-center justify-between border-b border-line bg-surface-2/60 px-3.5 py-2.5">
              <h3 class="text-[13px] font-semibold text-ink">Screen access</h3>
              <div class="flex gap-1.5">
                <ui-button variant="ghost" size="sm" (pressed)="selectAll(true)">Select all</ui-button>
                <ui-button variant="ghost" size="sm" (pressed)="selectAll(false)">Clear</ui-button>
              </div>
            </div>

            @if (treeLoading()) {
              <div class="p-3.5">
                <ui-skeleton [count]="5" [height]="32" />
              </div>
            } @else {
              <ul class="max-h-[52dvh] divide-y divide-line overflow-y-auto overscroll-contain">
                @for (node of permissions(); track node.id; let i = $index) {
                  <li class="stagger px-3.5 py-3" [style.--i]="i < 20 ? i : 20">
                    <app-permission-row [node]="node" (toggled)="toggleMenu($event.menuId, $event.checked)" (permission)="togglePermission($event.menuId, $event.permission)" />
                    @if (node.children.length) {
                      <ul class="mt-2 ml-2 space-y-2 border-l border-line pl-4">
                        @for (child of node.children; track child.id) {
                          <li>
                            <app-permission-row
                              [node]="child"
                              (toggled)="toggleMenu($event.menuId, $event.checked)"
                              (permission)="togglePermission($event.menuId, $event.permission)"
                            />
                          </li>
                        }
                      </ul>
                    }
                  </li>
                } @empty {
                  <li class="px-3.5 py-6 text-center text-[13px] text-faint">
                    No screens are registered yet — use “Register app screens” in the Menu registry.
                  </li>
                }
              </ul>
            }
          </div>

          <p class="flex items-center gap-2 text-[12.5px] text-faint">
            <ui-icon name="info" [size]="14" />
            Ticking a group grants every screen in it. Super admins see every screen regardless of these settings.
          </p>
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!userName().trim() || (!editing() && !password())" (pressed)="save()">
            {{ editing() ? 'Save access' : 'Create user' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class UsersPage {
  protected readonly store = new ListStore<AppUser>(() => posApi.users.search({}));
  protected readonly search = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<AppUser | null>(null);
  protected readonly userName = signal('');
  protected readonly password = signal('');
  protected readonly isActive = signal(true);
  protected readonly permissions = signal<MenuPermissionNode[]>([]);
  protected readonly treeLoading = signal(false);
  /** Screens granted per user id. `User/Search` leaves the grants out, so each user's tree is read for them. */
  private readonly screenCounts = signal<Record<number, number>>({});

  private readonly screens = (row: AppUser): number | undefined => this.screenCounts()[row.id];
  protected readonly columns = computed(() => {
    this.screenCounts();
    return COLUMNS(this.screens);
  });

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    return this.store.rows().filter((row) => (needle ? row.userName.toLowerCase().includes(needle) : true));
  });

  constructor() {
    this.load();
    effect((onCleanup) => {
      const rows = this.store.rows();
      let current = true;
      void Promise.all(
        rows.map(async (row) => {
          const tree = await posApi.menuTree(row.id, true).catch(() => null);
          return [row.id, Array.isArray(tree) ? grantedCount(tree) : grantedCount(row.menuPermissions)] as const;
        }),
      ).then((counts) => {
        if (current) this.screenCounts.set(Object.fromEntries(counts));
      });
      onCleanup(() => {
        current = false;
      });
    });
  }

  protected load(): void {
    void this.store.load();
  }

  /** `Menu/GenerateTreeData` answers the whole registry as a tree, flagged with what the user already has. */
  private async loadMenuTree(userId: number): Promise<void> {
    this.treeLoading.set(true);
    try {
      const tree = await posApi.menuTree(userId);
      this.permissions.set(Array.isArray(tree) ? tree : []);
    } catch {
      this.permissions.set([]);
    } finally {
      this.treeLoading.set(false);
    }
  }

  protected openEditor(user: AppUser | null): void {
    this.editing.set(user);
    this.userName.set(user?.userName ?? '');
    this.password.set('');
    this.isActive.set(user?.isActive ?? true);
    this.permissions.set([]);
    this.editorOpen.set(true);
    void this.loadMenuTree(user?.id ?? 0);
  }

  /** Ticking a screen grants it with "view"; ticking a group grants all of its screens. */
  protected toggleMenu(menuId: number, checked: boolean): void {
    this.permissions.update((nodes) =>
      settleParents(
        mapTree(nodes, (node) => {
          if (node.id !== menuId) return node;
          if (!checked) return setAll(node, false);
          const grant = (target: MenuPermissionNode): MenuPermissionNode => ({
            ...target,
            isSelected: true,
            permissionsKey: target.permissionsKey.some((flag) => flag.isSelected)
              ? target.permissionsKey
              : target.permissionsKey.map((flag) => ({ ...flag, isSelected: flag.permission === 'view' })),
            children: (target.children ?? []).map(grant),
          });
          return grant(node);
        }),
      ),
    );
  }

  protected togglePermission(menuId: number, permission: PermissionKey): void {
    this.permissions.update((nodes) =>
      mapTree(nodes, (node) =>
        node.id === menuId && node.isSelected
          ? {
              ...node,
              permissionsKey: node.permissionsKey.map((flag) =>
                flag.permission === permission ? { ...flag, isSelected: !flag.isSelected } : flag,
              ),
            }
          : node,
      ),
    );
  }

  protected selectAll(selected: boolean): void {
    this.permissions.update((nodes) => nodes.map((node) => setAll(node, selected)));
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const password = this.password();
    const editing = this.editing();
    const payload: Partial<AppUser> = {
      userName: this.userName().trim(),
      // Blank on an edit means "keep the current password" — never send an empty one.
      ...(password ? { password } : {}),
      isActive: this.isActive(),
      menuPermissions: this.permissions(),
      postBy: currentUserName(),
    };
    try {
      if (editing) {
        await posApi.users.update(editing.id, payload);
        toast.success('Access saved', `${payload.userName}'s permissions were updated.`);
      } else {
        await posApi.users.create(payload);
        toast.success('User created', `${payload.userName} can now sign in.`);
      }
      this.editorOpen.set(false);
      this.load();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(user: AppUser): Promise<void> {
    if (!(await confirm.askDelete(`user “${user.userName}”`))) return;
    try {
      await posApi.users.remove(user.id);
      this.store.removeWhere((candidate) => candidate.id === user.id);
      toast.success('User deleted', `${user.userName} can no longer sign in.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Username: row.userName,
      Active: row.isActive ? 'Yes' : 'No',
      'Screens granted': this.screens(row) ?? '',
      'Created by': row.postBy ?? '',
      Created: prettyDate(row.postDate),
    }));
  }

  protected exportCsv(): void {
    downloadCsv('users', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Users & access',
      subtitle: 'Operator accounts and how much of the app each one can reach',
      filename: 'users',
      filters: [{ label: 'Search', value: this.search() || 'All records' }],
      summary: [
        { label: 'Accounts', value: String(filtered.length) },
        { label: 'Active', value: String(filtered.filter((row) => row.isActive).length) },
      ],
      sections: [{ rows: this.reportRows(), emptyMessage: 'No user accounts yet.' }],
    });
  }
}
