import { Component, ElementRef, computed, effect, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { config } from '@/lib/config';
import { watch } from '@/lib/store';
import { UiIcon } from '@/ui/icon';
import { mobileNavOpen, sidebarCollapsed } from './layout-state';
import { currentPath, isUnder, navigation, type NavSection } from './navigation';

const RAIL_WIDTH = 74;

/** A collapsed rail shows a group's links in a flyout beside its icon. */
interface Flyout {
  label: string;
  top: number;
  left: number;
  /** Opened from the keyboard, so focus moves into it. */
  keyboard: boolean;
}

const LINK_ACTIVE =
  'before:absolute before:top-1/2 before:-left-3.25 before:h-4 before:w-0.5 before:-translate-y-1/2 before:scale-y-0 before:rounded-full before:bg-brand before:transition-transform before:duration-300';

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, UiIcon],
  template: `
    <aside
      class="flex h-full flex-col border-r border-line bg-surface transition-[width] duration-300 ease-[var(--ease-out-expo)]"
      [style.width.px]="collapsed() ? railWidth : 264"
    >
      <!-- Brand -->
      <div class="flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <a
          routerLink="/dashboard"
          class="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-lg"
          [attr.aria-label]="collapsed() ? appName + ' home' : null"
          (click)="closeMobile()"
        >
          <span
            class="grid size-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-fill-brand to-fill-accent text-white shadow-glow"
          >
            <ui-icon name="zap" [size]="19" />
          </span>
          @if (!collapsed()) {
            <span class="animate-fade min-w-0">
              <span class="block truncate text-[15px] leading-tight font-semibold text-ink">{{ appName }}</span>
              <span class="block truncate text-[11px] text-faint">{{ tagline }}</span>
              <span class="sr-only">, home</span>
            </span>
          }
        </a>
        @if (mobile()) {
          <button
            type="button"
            class="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label="Close navigation"
            (click)="closeMobile()"
          >
            <ui-icon name="close" [size]="17" />
          </button>
        }
      </div>

      <!-- Navigation -->
      <nav class="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2.5 py-3" aria-label="Main">
        <ul class="space-y-0.5">
          @for (section of sections(); track section.label; let i = $index) {
            <li class="stagger" [style.--i]="i < 14 ? i : 14">
              @if (section.path) {
                <a
                  [routerLink]="section.path"
                  [attr.aria-current]="under(section.path) ? 'page' : null"
                  [class]="
                    'group relative flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13.5px] transition-colors duration-200 hover:bg-surface-2 hover:text-ink ' +
                    (under(section.path) ? 'bg-brand-soft font-semibold text-brand-text hover:bg-brand-soft' : 'text-muted')
                  "
                  [attr.title]="collapsed() ? section.label : null"
                  (click)="closeMobile()"
                >
                  <ui-icon
                    [name]="section.icon"
                    [size]="18"
                    class="shrink-0 transition-transform duration-300 group-hover:scale-110"
                  />
                  @if (!collapsed()) {
                    <span class="truncate">{{ section.label }}</span>
                  }
                </a>
              } @else {
                @let active = sectionActive(section);
                @let expanded = isExpanded(section.label);
                @let flyoutOpen = flyout()?.label === section.label;
                <button
                  type="button"
                  [attr.data-flyout-trigger]="collapsed() || null"
                  [class]="
                    'group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13.5px] transition-colors duration-200 hover:bg-surface-2 hover:text-ink ' +
                    (active ? 'font-semibold text-brand-text ' : 'text-muted ') +
                    (collapsed() && (active || flyoutOpen) ? 'bg-brand-soft' : '')
                  "
                  [attr.aria-expanded]="collapsed() ? flyoutOpen : expanded"
                  [attr.aria-haspopup]="collapsed() ? 'menu' : null"
                  [attr.title]="collapsed() ? section.label : null"
                  (click)="onSection(section, $event)"
                >
                  <ui-icon
                    [name]="section.icon"
                    [size]="18"
                    class="shrink-0 transition-transform duration-300 group-hover:scale-110"
                  />
                  @if (!collapsed()) {
                    <span class="min-w-0 flex-1 truncate text-left">{{ section.label }}</span>
                    <ui-icon
                      name="chevronDown"
                      [size]="14"
                      [class]="'shrink-0 text-faint transition-transform duration-300 ' + (expanded ? 'rotate-180' : '')"
                    />
                  }
                </button>

                @if (!collapsed()) {
                  <div class="collapse-grid" [attr.data-open]="expanded" [inert]="!expanded">
                    <div>
                      <ul class="mt-0.5 ml-4.75 space-y-0.5 border-l border-line pl-3">
                        @for (link of section.links; track link.path) {
                          <li>
                            <a
                              [routerLink]="link.path"
                              [attr.aria-current]="url() === link.path ? 'page' : null"
                              [class]="
                                'relative block rounded-lg px-2.5 py-1.75 text-[13px] transition-colors duration-200 hover:bg-surface-2 hover:text-ink ' +
                                linkActive +
                                (url() === link.path ? ' font-medium text-brand-text before:scale-y-100' : ' text-muted')
                              "
                              (click)="closeMobile()"
                              >{{ link.label }}</a
                            >
                          </li>
                        }
                      </ul>
                    </div>
                  </div>
                }
              }
            </li>
          }
        </ul>
      </nav>

      <!-- Collapse control — the drawer on small screens is always full width. -->
      @if (!mobile()) {
        <div class="border-t border-line p-2.5">
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            [attr.aria-label]="collapsed() ? 'Expand sidebar' : 'Collapse sidebar'"
            (click)="toggleCollapsed()"
          >
            <ui-icon
              name="chevronLeft"
              [size]="17"
              [class]="'shrink-0 transition-transform duration-300 ' + (collapsed() ? 'rotate-180' : '')"
            />
            @if (!collapsed()) {
              <span>Collapse</span>
            }
          </button>
        </div>
      }

      @if (flyout(); as open) {
        @if (flyoutSection()?.links; as links) {
          <div
            #flyoutEl
            class="menu-in fixed z-[60] w-56 overflow-hidden rounded-xl border border-line bg-surface p-1.5 shadow-float"
            [style.top.px]="open.top"
            [style.left.px]="open.left"
            style="transform-origin: left top"
            role="menu"
            [attr.aria-label]="open.label"
            (keydown)="onFlyoutKey($event)"
          >
            <p class="px-2.5 pt-1.5 pb-2 text-[11px] font-semibold tracking-wider text-faint uppercase">
              {{ open.label }}
            </p>
            @for (link of links; track link.path) {
              <a
                [routerLink]="link.path"
                role="menuitem"
                [attr.aria-current]="url() === link.path ? 'page' : null"
                [class]="
                  'block rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-surface-2 hover:text-ink ' +
                  (url() === link.path ? 'bg-brand-soft font-medium text-brand-text' : 'text-muted')
                "
                (click)="flyout.set(null)"
                >{{ link.label }}</a
              >
            }
          </div>
        }
      }
    </aside>
  `,
})
export class AppSidebar {
  readonly mobile = input(false);

  protected readonly appName = config.appName;
  protected readonly tagline = config.tagline;
  protected readonly railWidth = RAIL_WIDTH;
  protected readonly linkActive = LINK_ACTIVE;

  protected readonly url = currentPath();
  protected readonly sections = navigation();
  private readonly storedCollapsed = watch(sidebarCollapsed);
  protected readonly collapsed = computed(() => !this.mobile() && this.storedCollapsed());

  /** The group holding the current route is always open; others follow the user. */
  private readonly owner = computed(
    () => this.sections().find((section) => section.links?.some((link) => isUnder(this.url(), link.path)))?.label,
  );
  private readonly toggled = signal<Record<string, boolean>>({});

  protected readonly flyout = signal<Flyout | null>(null);
  private readonly flyoutEl = viewChild<ElementRef<HTMLElement>>('flyoutEl');
  protected readonly flyoutSection = computed(() => {
    const open = this.flyout();
    return open ? this.sections().find((section) => section.label === open.label) : undefined;
  });

  constructor() {
    // A flyout closes on navigation, on expanding the rail, and on a click or Escape elsewhere.
    effect(() => {
      this.url();
      this.collapsed();
      untracked(() => this.flyout.set(null));
    });

    effect((onCleanup) => {
      if (!this.flyout()) return;
      const onPointer = (event: PointerEvent) => {
        const target = event.target as Element | null;
        if (this.flyoutEl()?.nativeElement.contains(target) || target?.closest?.('[data-flyout-trigger]')) return;
        this.flyout.set(null);
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') this.flyout.set(null);
      };
      document.addEventListener('pointerdown', onPointer, true);
      document.addEventListener('keydown', onKey);
      onCleanup(() => {
        document.removeEventListener('pointerdown', onPointer, true);
        document.removeEventListener('keydown', onKey);
      });
    });

    effect(() => {
      const element = this.flyoutEl()?.nativeElement;
      if (untracked(this.flyout)?.keyboard) element?.querySelector<HTMLElement>('a')?.focus();
    });
  }

  protected under(path: string): boolean {
    return isUnder(this.url(), path);
  }

  protected sectionActive(section: NavSection): boolean {
    return !!section.links?.some((link) => isUnder(this.url(), link.path));
  }

  protected isExpanded(label: string): boolean {
    return this.toggled()[label] ?? label === this.owner();
  }

  protected closeMobile(): void {
    mobileNavOpen.set(false);
  }

  protected toggleCollapsed(): void {
    sidebarCollapsed.set(!this.collapsed());
  }

  protected onSection(section: NavSection, event: MouseEvent): void {
    if (this.collapsed()) {
      this.openFlyout(section, event.currentTarget as HTMLElement, event.detail === 0);
      return;
    }
    const expanded = this.isExpanded(section.label);
    this.toggled.update((current) => ({ ...current, [section.label]: !expanded }));
  }

  private openFlyout(section: NavSection, trigger: HTMLElement, keyboard: boolean): void {
    if (this.flyout()?.label === section.label) {
      this.flyout.set(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const height = 52 + (section.links?.length ?? 0) * 36;
    this.flyout.set({
      label: section.label,
      keyboard,
      // The rail only exists on desktop, pinned to the left edge; anchor to its
      // final width rather than the trigger, which may still be mid-transition.
      left: RAIL_WIDTH + 8,
      top: Math.max(8, Math.min(rect.top - 6, window.innerHeight - height - 8)),
    });
  }

  /** Arrow keys walk the flyout's links; Escape is handled by the document listener. */
  protected onFlyoutKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const links = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('a')];
    const index = links.indexOf(document.activeElement as HTMLElement);
    links[(index + step + links.length) % links.length]?.focus();
  }
}
