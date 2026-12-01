import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { auth, authBusy } from '@/lib/auth';
import { config } from '@/lib/config';
import { session, sessionRestored } from '@/lib/session';
import { watch } from '@/lib/store';
import { isDark, systemDark, themePreference, toggleTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { UiButton } from '@/ui/button';
import { UiIcon } from '@/ui/icon';
import { UiField } from '@/ui/primitives';
import { UiAutofocus } from '../../shared/directives/motion';

/** Where to go after sign-in: an in-app path only, never `//host` or `/\host`. */
export function safeReturnUrl(value: string | null | undefined): string {
  return value && /^\/(?![/\\])/.test(value) ? value : '/dashboard';
}

const METRICS = [
  { label: 'Equipment', value: 'Analysers' },
  { label: 'Consumables', value: 'Reagents' },
  { label: 'Modules', value: '15' },
];

@Component({
  selector: 'app-login',
  imports: [UiButton, UiIcon, UiField, UiAutofocus],
  template: `
    <div class="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <!-- Brand panel -->
      <section
        class="relative hidden overflow-hidden bg-linear-to-br from-fill-brand via-fill-brand to-fill-accent p-12 text-white lg:flex lg:flex-col"
        aria-hidden="true"
      >
        <div class="grid-dots absolute inset-0 opacity-[0.14]"></div>
        <div class="animate-float absolute -top-24 -right-16 size-96 rounded-full bg-white/10 blur-3xl"></div>
        <div
          class="animate-float absolute -bottom-32 -left-20 size-[26rem] rounded-full bg-black/15 blur-3xl"
          style="animation-delay: -3s"
        ></div>

        <div class="relative flex items-center gap-3">
          <span class="grid size-11 place-items-center rounded-2xl bg-white/15 backdrop-blur">
            <ui-icon name="zap" [size]="22" />
          </span>
          <div>
            <p class="text-[17px] leading-tight font-semibold">{{ appName }}</p>
            <p class="text-[12.5px] text-white/70">{{ tagline }}</p>
          </div>
        </div>

        <div class="relative mt-auto max-w-lg">
          <h2 class="text-[34px] leading-[1.15] font-semibold tracking-tight">
            Machines, reagents and the books that follow them.
          </h2>
          <p class="mt-4 text-[15px] leading-relaxed text-white/80">
            Invoice a hospital at its agreed rates, receive from suppliers, track every serial number, settle loans
            and close the day — without a second system.
          </p>

          <dl class="mt-10 grid grid-cols-3 gap-6">
            @for (metric of metrics; track metric.label) {
              <div>
                <dt class="text-[12px] tracking-wide text-white/60 uppercase">{{ metric.label }}</dt>
                <dd class="mt-1 text-[20px] font-semibold">{{ metric.value }}</dd>
              </div>
            }
          </dl>
        </div>
      </section>

      <!-- Form panel -->
      <main class="relative flex items-center justify-center bg-bg px-5 py-10">
        <button
          type="button"
          class="absolute top-5 right-5 grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
          [attr.aria-label]="dark() ? 'Switch to light theme' : 'Switch to dark theme'"
          (click)="flipTheme($event)"
        >
          <ui-icon [name]="dark() ? 'moon' : 'sun'" [size]="18" />
        </button>

        <div class="animate-rise w-full max-w-sm">
          <div class="mb-8 lg:hidden">
            <span
              class="grid size-12 place-items-center rounded-2xl bg-linear-to-br from-fill-brand to-fill-accent text-white shadow-glow"
            >
              <ui-icon name="zap" [size]="24" />
            </span>
          </div>

          <h1 class="text-[26px] font-semibold tracking-tight text-ink">Welcome back</h1>
          <p class="mt-1.5 text-[14px] text-muted">Sign in to open the terminal and today’s books.</p>

          <form class="mt-8 space-y-4" (submit)="onSubmit($event)" novalidate>
            <ui-field label="Username" for="username" [required]="true" [error]="usernameError()">
              <input
                id="username"
                uiAutofocus
                type="text"
                class="ctl"
                autocomplete="username"
                [value]="username()"
                [attr.aria-invalid]="usernameError() ? true : null"
                (input)="username.set($any($event.target).value)"
                (blur)="touch('username')"
              />
            </ui-field>

            <ui-field label="Password" for="password" [required]="true" [error]="passwordError()">
              <div class="relative">
                <input
                  id="password"
                  [type]="revealed() ? 'text' : 'password'"
                  class="ctl pr-11"
                  autocomplete="current-password"
                  placeholder="••••••••"
                  [value]="password()"
                  [attr.aria-invalid]="passwordError() ? true : null"
                  (input)="password.set($any($event.target).value)"
                  (blur)="touch('password')"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-faint transition hover:text-ink"
                  [attr.aria-label]="revealed() ? 'Hide password' : 'Show password'"
                  (click)="revealed.set(!revealed())"
                >
                  <ui-icon [name]="revealed() ? 'eye' : 'lock'" [size]="16" />
                </button>
              </div>
            </ui-field>

            <div class="flex items-center justify-end pt-1">
              <button
                type="button"
                class="rounded text-[13px] font-medium text-brand-text transition hover:underline"
                (click)="forgot()"
              >
                Forgot password?
              </button>
            </div>

            <ui-button type="submit" variant="primary" size="lg" [block]="true" [loading]="busy()" trailingIcon="arrowRight">
              Sign in
            </ui-button>

            <div class="flex items-center gap-3 py-1">
              <span class="h-px flex-1 bg-line"></span>
              <span class="text-[11.5px] tracking-wide text-faint uppercase">or</span>
              <span class="h-px flex-1 bg-line"></span>
            </div>

            <ui-button variant="outline" size="lg" [block]="true" icon="compass" [disabled]="busy()" (pressed)="exploreAsGuest()">
              Explore as guest
            </ui-button>
          </form>
        </div>
      </main>
    </div>
  `,
})
export class LoginPage {
  private readonly router = inject(Router);
  protected readonly metrics = METRICS;
  protected readonly appName = config.appName;
  protected readonly tagline = config.tagline;

  protected readonly busy = watch(authBusy);
  private readonly restored = watch(sessionRestored);
  private readonly signedIn = watch(session, (state) => !!state);
  private readonly preference = watch(themePreference);
  private readonly system = watch(systemDark);
  protected readonly dark = computed(() => isDark(this.preference(), this.system()));

  protected readonly username = signal('');
  protected readonly password = signal('');
  private readonly touched = signal({ username: false, password: false });
  protected readonly revealed = signal(false);

  protected readonly usernameError = computed(() =>
    this.touched().username && !this.username().trim() ? 'Enter your username.' : '',
  );
  protected readonly passwordError = computed(() =>
    this.touched().password && !this.password() ? 'Enter your password.' : '',
  );

  constructor() {
    // Already signed in: there is nothing to do here.
    effect(() => {
      if (this.restored() && this.signedIn()) {
        const returnUrl = new URLSearchParams(window.location.search).get('returnUrl');
        void this.router.navigateByUrl(safeReturnUrl(returnUrl), { replaceUrl: true });
      }
    });
  }

  protected touch(field: 'username' | 'password'): void {
    this.touched.update((t) => ({ ...t, [field]: true }));
  }

  protected flipTheme(event: MouseEvent): void {
    toggleTheme(event.currentTarget as HTMLElement);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.touched.set({ username: true, password: true });
    const username = this.username().trim();
    if (!username || !this.password()) {
      // Take the user (and a screen reader) to the first field to fix; its error is linked to it.
      document.getElementById(username ? 'password' : 'username')?.focus();
      return;
    }
    try {
      await auth.login({ username, password: this.password() });
      toast.success('Signed in', `Welcome back, ${username}.`);
    } catch {
      // The transport has already surfaced the reason.
    }
  }

  protected async exploreAsGuest(): Promise<void> {
    try {
      await auth.loginAsGuest();
      toast.info('Guest session', 'You are exploring with a read-only token.');
    } catch {
      /* reported by the transport */
    }
  }

  protected async forgot(): Promise<void> {
    const username = this.username().trim();
    if (!username) {
      toast.warn('Username needed', 'Type your username first, then request a reset link.');
      return;
    }
    try {
      await auth.forgotPassword(username);
      toast.success('Reset requested', `We sent reset instructions for ${username}.`);
    } catch {
      /* reported by the transport */
    }
  }
}
