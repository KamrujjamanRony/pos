import { Component, ElementRef, computed, effect, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { auth } from '@/lib/auth';
import { initials } from '@/lib/format';
import { access, mayOpenPath } from '@/lib/permissions';
import { session } from '@/lib/session';
import { watch } from '@/lib/store';
import { isDark, systemDark, themePreference, toggleTheme } from '@/lib/theme';
import { UiIcon } from '@/ui/icon';
import { mobileNavOpen, openPalette } from './layout-state';
import { NAVIGATION, currentPath, isUnder } from './navigation';

const NOTES = [
  { title: 'Low stock on some items', detail: 'Balance is at or below the reorder level.', tone: 'bg-warn' },
  { title: 'Courier parcels awaiting update', detail: 'Some invoices are still marked in transit.', tone: 'bg-info' },
  { title: 'Overdue customer balances', detail: 'Receivables are ageing past 30 days.', tone: 'bg-neg' },
];

const MENU_LINK =
  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted transition hover:bg-surface-2 hover:text-ink';

interface Crumb {
  label: string;
  path?: string;
}

/** Walks the navigation model to label the current location. */
function breadcrumbs(url: string): Crumb[] {
  const trail: Crumb[] = [{ label: 'Workspace' }];
  for (const section of NAVIGATION) {
    if (section.path && isUnder(url, section.path)) {
      trail.push({ label: section.label, path: section.path });
      return trail;
    }
    const link =
      section.links?.find((candidate) => candidate.path === url) ??
      section.links?.find((candidate) => isUnder(url, candidate.path));
    if (link) {
      trail.push({ label: section.label });
      trail.push({ label: link.label, path: link.path });
      if (url !== link.path) trail.push({ label: url.endsWith('/new') ? 'New' : 'Detail' });
      return trail;
    }
  }
  return trail;
}

@Component({
  selector: 'app-topbar',
  imports: [RouterLink, UiIcon],
  template: `
    <header class="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line px-4 sm:px-5">
      <button
        type="button"
        class="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink lg:hidden"
        aria-label="Open navigation"
        (click)="openMobile()"
      >
        <ui-icon name="menu" [size]="19" />
      </button>

      <nav aria-label="Breadcrumb" class="hidden min-w-0 sm:block">
        <ol class="flex min-w-0 items-center gap-1.5 text-[13px] whitespace-nowrap">
          @for (crumb of trail(); track $index; let index = $index, last = $last) {
            <li
              [class]="
                'flex items-center gap-1.5 ' +
                (last ? 'min-w-0 ' : 'shrink-0 ') +
                (index > 0 && !last ? 'max-md:hidden' : '')
              "
            >
              @if (!last && crumb.path) {
                <a [routerLink]="crumb.path" class="rounded text-muted transition hover:text-ink">{{ crumb.label }}</a>
              } @else {
                <span class="truncate font-medium text-ink" [attr.aria-current]="last ? 'page' : null">{{
                  crumb.label
                }}</span>
              }
              @if (!last) {
                <ui-icon name="chevronRight" [size]="13" class="text-faint" />
              }
            </li>
          }
        </ol>
      </nav>

      <div class="flex-1"></div>

      @if (guest()) {
        <span
          class="hidden shrink-0 items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-[11.5px] font-semibold text-warn sm:inline-flex"
          title="Guest sessions can browse but not save. Sign in with your account to make changes."
        >
          <ui-icon name="lock" [size]="12" />
          Read-only
        </span>
      }

      <button
        type="button"
        class="hidden items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[13px] text-faint transition hover:border-line-strong hover:text-muted md:flex"
        (click)="openPalette()"
      >
        <ui-icon name="search" [size]="15" />
        <span>Search or jump to…</span>
        <kbd class="ml-4 rounded border border-line bg-surface-2 px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-muted">{{
          shortcutHint
        }}</kbd>
      </button>

      <button
        type="button"
        class="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink md:hidden"
        aria-label="Search"
        (click)="openPalette()"
      >
        <ui-icon name="search" [size]="18" />
      </button>

      <button
        type="button"
        class="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
        [attr.aria-label]="dark() ? 'Switch to light theme' : 'Switch to dark theme'"
        (click)="toggleTheme($event)"
      >
        <span [class]="'grid transition-transform duration-500 ' + (dark() ? 'rotate-180' : '')">
          <ui-icon [name]="dark() ? 'moon' : 'sun'" [size]="18" />
        </span>
      </button>

      <div #alertsWrap class="relative">
        <button
          type="button"
          class="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
          aria-label="Notifications"
          [attr.aria-expanded]="alertsOpen()"
          (click)="alertsOpen.set(!alertsOpen())"
        >
          <ui-icon name="bell" [size]="18" />
          <span
            class="absolute top-1.5 right-1.5 size-2 rounded-full bg-neg ring-2 ring-[var(--c-surface)]"
            aria-hidden="true"
          ></span>
        </button>
        @if (alertsOpen()) {
          <div
            class="menu-in absolute right-0 z-50 mt-2 w-80 origin-top-right overflow-hidden rounded-xl border border-line bg-surface shadow-float"
          >
            <p class="border-b border-line px-4 py-3 text-[13px] font-semibold text-ink">Shift notes</p>
            <ul class="divide-y divide-line">
              @for (note of notes; track note.title) {
                <li class="flex gap-3 px-4 py-3">
                  <span [class]="'mt-1 size-2 shrink-0 rounded-full ' + note.tone" aria-hidden="true"></span>
                  <div class="min-w-0">
                    <p class="text-[13px] font-medium text-ink">{{ note.title }}</p>
                    <p class="mt-0.5 text-[12px] text-muted">{{ note.detail }}</p>
                  </div>
                </li>
              }
            </ul>
          </div>
        }
      </div>

      <div #accountWrap class="relative">
        <button
          type="button"
          class="flex items-center gap-2.5 rounded-xl py-1 pr-2 pl-1 transition hover:bg-surface-2"
          [attr.aria-expanded]="menuOpen()"
          (click)="menuOpen.set(!menuOpen())"
        >
          <span
            aria-hidden="true"
            class="grid size-8 place-items-center rounded-lg text-[12px] font-semibold text-white"
            style="background: linear-gradient(135deg, var(--c-fill-brand), var(--c-fill-accent))"
            >{{ initials(user()?.displayName) }}</span
          >
          <span class="hidden text-left sm:block">
            <span class="block text-[13px] leading-tight font-medium text-ink">{{ user()?.displayName }}</span>
            <span class="block text-[11px] text-faint">{{ user()?.role }}</span>
          </span>
          <span class="sr-only">, account menu</span>
          <ui-icon name="chevronDown" [size]="14" class="hidden text-faint sm:inline-flex" />
        </button>

        @if (menuOpen()) {
          <div
            class="menu-in absolute right-0 z-50 mt-2 w-56 origin-top-right overflow-hidden rounded-xl border border-line bg-surface shadow-float"
          >
            <div class="border-b border-line px-4 py-3">
              <p class="truncate text-[13px] font-semibold text-ink">{{ user()?.displayName }}</p>
              <p class="truncate text-[12px] text-muted">&#64;{{ user()?.userName }}</p>
            </div>
            <div class="p-1.5">
              <!-- Only links the route guard would let through (same rule as the sidebar). -->
              @if (mayOpen('/admin/settings')) {
                <a routerLink="/admin/settings" [class]="menuLink" (click)="menuOpen.set(false)">
                  <ui-icon name="settings" [size]="16" />
                  Workspace settings
                </a>
              }
              @if (mayOpen('/admin/users')) {
                <a routerLink="/admin/users" [class]="menuLink" (click)="menuOpen.set(false)">
                  <ui-icon name="key" [size]="16" />
                  Users &amp; access
                </a>
              }
              @if (!guest()) {
                <button type="button" [class]="menuLink + ' w-full text-left'" (click)="signOutEverywhere()">
                  <ui-icon name="lock" [size]="16" />
                  Sign out of all devices
                </button>
              }
              <button
                type="button"
                class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-neg transition hover:bg-neg-soft"
                (click)="signOut()"
              >
                <ui-icon name="logout" [size]="16" />
                Sign out
              </button>
            </div>
          </div>
        }
      </div>
    </header>
  `,
})
export class AppTopbar {
  protected readonly notes = NOTES;
  protected readonly menuLink = MENU_LINK;
  protected readonly initials = initials;

  private readonly url = currentPath();
  protected readonly trail = computed(() => breadcrumbs(this.url()));
  protected readonly user = watch(session, (state) => state?.user ?? null);
  protected readonly guest = computed(() => this.user()?.role === 'Guest');
  private readonly access = watch(access);
  private readonly preference = watch(themePreference);
  private readonly system = watch(systemDark);
  protected readonly dark = computed(() => isDark(this.preference(), this.system()));

  protected readonly menuOpen = signal(false);
  protected readonly alertsOpen = signal(false);
  private readonly alertsWrap = viewChild.required<ElementRef<HTMLElement>>('alertsWrap');
  private readonly accountWrap = viewChild.required<ElementRef<HTMLElement>>('accountWrap');
  protected readonly shortcutHint = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  constructor() {
    // Listen on the document and dismiss whatever the click fell outside of.
    effect((onCleanup) => {
      if (!this.menuOpen() && !this.alertsOpen()) return;
      const onClick = (event: MouseEvent) => {
        const target = event.target as Node;
        if (!this.alertsWrap().nativeElement.contains(target)) this.alertsOpen.set(false);
        if (!this.accountWrap().nativeElement.contains(target)) this.menuOpen.set(false);
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          this.alertsOpen.set(false);
          this.menuOpen.set(false);
        }
      };
      document.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey);
      onCleanup(() => {
        document.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey);
      });
    });
  }

  protected openMobile(): void {
    mobileNavOpen.set(true);
  }

  protected openPalette(): void {
    openPalette();
  }

  protected toggleTheme(event: MouseEvent): void {
    toggleTheme(event.currentTarget as HTMLElement);
  }

  protected mayOpen(path: string): boolean {
    return mayOpenPath(this.access(), path);
  }

  protected signOutEverywhere(): void {
    this.menuOpen.set(false);
    void auth.confirmLogoutAll();
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    auth.logout();
  }
}
