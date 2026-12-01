import { Component, ElementRef, computed, effect, signal, untracked, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterOutlet } from '@angular/router';
import { inject } from '@angular/core';
import { inFlight } from '@/lib/api';
import { keepFresh } from '@/lib/live-refresh';
import { lookups } from '@/lib/lookups';
import { session, sessionRestored } from '@/lib/session';
import { watch } from '@/lib/store';
import { keepSessionAlive } from '@/lib/token-refresh';
import { AppCommandPalette } from './command-palette';
import { AppConnectionBanner } from './connection-banner';
import { mobileNavOpen, restoreLayout } from './layout-state';
import { currentPath } from './navigation';
import { mayOpen } from './access-guard';
import { access } from '@/lib/permissions';
import { AppSidebar } from './sidebar';
import { AppTopbar } from './topbar';

/** Authenticated chrome: sidebar, topbar, progress bar and the routed page. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, AppSidebar, AppTopbar, AppCommandPalette, AppConnectionBanner],
  template: `
    @if (!restored() || !signedIn()) {
      <div class="grid h-dvh place-items-center bg-bg" aria-busy="true">
        <span
          class="size-8 animate-spin rounded-full border-2 border-brand border-t-transparent"
          aria-label="Loading"
        ></span>
      </div>
    } @else {
      <!-- Says which page opened after an in-app move; focus stays where the user was. -->
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ pageAnnouncement() }}</p>
      <!-- Indeterminate progress for in-flight requests. Mounted only while busy,
           so an idle app runs no infinite animation underneath open dialogs. Visual only: background
           refreshes run every minute and would be noise for screen readers. -->
      @if (busy()) {
        <div
          class="animate-fade pointer-events-none fixed inset-x-0 top-0 z-120 h-0.5 overflow-hidden"
          aria-hidden="true"
        >
          <div
            class="h-full w-1/3 rounded-full bg-linear-to-r from-transparent via-brand to-transparent"
            style="animation: sweep 1.1s linear infinite"
          ></div>
        </div>
      }

      <!-- WCAG 2.4.1: the first Tab stop skips the sidebar and top bar. -->
      <a
        href="#main-content"
        class="sr-only rounded-lg bg-surface px-4 py-2 text-sm font-semibold text-ink shadow-float focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-130"
        (click)="skipToMain($event)"
        >Skip to main content</a
      >
      <div class="flex h-dvh overflow-hidden bg-bg">
        <div class="hidden shrink-0 lg:block">
          <app-sidebar />
        </div>

        @if (mobileOpen()) {
          <div
            class="animate-fade fixed inset-0 z-50 bg-black/55 lg:hidden"
            (click)="closeMobile()"
            aria-hidden="true"
          ></div>
          <div
            class="fixed inset-y-0 left-0 z-50 shadow-float lg:hidden"
            style="animation: drawer-from-left 0.34s var(--ease-out-expo) both"
          >
            <app-sidebar [mobile]="true" />
          </div>
        }

        <div class="flex min-w-0 flex-1 flex-col">
          <app-topbar />
          <app-connection-banner />
          <main #scroller id="main-content" tabindex="-1" class="min-h-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]">
            @for (key of routeKey(); track key) {
              <div class="route-enter mx-auto w-full max-w-[1600px] p-4 sm:p-6">
                <router-outlet />
              </div>
            }
          </main>
        </div>
      </div>

      <app-command-palette />
    }
  `,
  host: {
    '(document:keydown.escape)': 'closeMobile()',
  },
})
export class AppShell {
  private readonly router = inject(Router);
  protected readonly restored = watch(sessionRestored);
  protected readonly signedIn = watch(session, (state) => !!state);
  protected readonly busy = watch(inFlight, (n) => n > 0);
  protected readonly mobileOpen = watch(mobileNavOpen);
  private readonly path = currentPath();
  private readonly grants = watch(access);
  /** The route content re-enters (and replays its rise) whenever the path changes. */
  protected readonly routeKey = computed(() => [this.path()]);
  private readonly title = inject(Title);
  /** The page name for screen readers, set after each in-app navigation (not on the first load). */
  protected readonly pageAnnouncement = signal('');
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  /** Moves focus into the page itself (a plain #fragment would resolve against <base href> and reload). */
  protected skipToMain(event: Event): void {
    event.preventDefault();
    this.scroller()?.nativeElement.focus();
  }

  constructor() {
    restoreLayout();

    // A route change only swaps the content and the tab title, which screen readers do not read out.
    let shownPath = untracked(this.path);
    effect((onCleanup) => {
      const path = this.path();
      if (path === shownPath) return;
      shownPath = path;
      this.pageAnnouncement.set('');
      // The router sets the title as the navigation ends; read it a moment later.
      const timer = setTimeout(() => this.pageAnnouncement.set(this.title.getTitle().split(' · ')[0]), 150);
      onCleanup(() => clearTimeout(timer));
    });

    // Renews the access token shortly before it expires, for as long as someone is signed in.
    effect((onCleanup) => {
      if (this.signedIn()) onCleanup(keepSessionAlive());
    });

    // Pickers pick up the customers, items and accounts other users add: every minute while
    // the tab is visible, and on returning to it. An unchanged list costs no re-render.
    effect((onCleanup) => {
      if (this.signedIn()) onCleanup(keepFresh(lookups.refreshAll, 60_000));
    });

    // The guard: once storage has been read, a missing session means sign in,
    // remembering where the user was headed so they land back there.
    effect(() => {
      if (this.restored() && !this.signedIn()) {
        untracked(() => {
          lookups.reset();
          const here = window.location.pathname + window.location.search;
          void this.router.navigate(['/login'], {
            replaceUrl: true,
            queryParams: here && here !== '/' ? { returnUrl: here } : {},
          });
        });
      }
    });

    // Grants can change while a screen is open (a token refresh carries the latest ones):
    // leave a screen the user may no longer open.
    effect(() => {
      this.grants();
      const here = this.path();
      untracked(() => {
        if (this.signedIn() && !mayOpen(here)) void this.router.navigate(['/dashboard'], { replaceUrl: true });
      });
    });

    // Each navigation starts at the top of the page, like a full page load.
    effect(() => {
      this.path();
      untracked(() => {
        this.scroller()?.nativeElement.scrollTo({ top: 0, behavior: 'instant' });
        mobileNavOpen.set(false);
      });
    });
  }

  protected closeMobile(): void {
    mobileNavOpen.set(false);
  }
}
