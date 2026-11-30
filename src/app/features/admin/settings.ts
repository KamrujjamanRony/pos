import { Component, computed, signal } from '@angular/core';
import { auth } from '@/lib/auth';
import { config } from '@/lib/config';
import { confirm } from '@/lib/confirm';
import { posApi } from '@/lib/pos-api';
import { print, type Letterhead } from '@/lib/print-service';
import { session } from '@/lib/session';
import { watch } from '@/lib/store';
import { isDark, systemDark, themePreference, type ThemePreference } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { UiButton } from '@/ui/button';
import { UiIcon } from '@/ui/icon';
import { UiSegmented } from '@/ui/overlays';
import { UiBadge, UiCard, UiField, UiPageHeader } from '@/ui/primitives';

const THEME_OPTIONS = [
  { value: 'light' as ThemePreference, label: 'Light', icon: 'sun' as const },
  { value: 'dark' as ThemePreference, label: 'Dark', icon: 'moon' as const },
  { value: 'system' as ThemePreference, label: 'System', icon: 'monitor' as const },
];

@Component({
  selector: 'app-settings',
  imports: [UiButton, UiIcon, UiSegmented, UiBadge, UiCard, UiField, UiPageHeader],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="settings" title="Workspace settings" subtitle="Appearance, connection details and the print letterhead." />

      <div class="grid gap-4 xl:grid-cols-2">
        <ui-card heading="Appearance" subheading="Applies to this browser only" icon="sun">
          <div class="space-y-4">
            <div>
              <p class="mb-2 text-[12.5px] font-medium text-muted">Theme</p>
              <ui-segmented [options]="themeOptions" [value]="preference()" (valueChange)="setTheme($event)" ariaLabel="Theme" />
            </div>
            <div class="flex items-center gap-3 rounded-xl border border-line bg-surface-2/50 p-3.5">
              <span class="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand-text">
                <ui-icon [name]="dark() ? 'moon' : 'sun'" [size]="18" />
              </span>
              <div class="min-w-0">
                <p class="text-[13px] font-medium text-ink">Currently {{ dark() ? 'dark' : 'light' }}</p>
                <p class="text-[12px] text-muted">
                  {{ preference() === 'system' ? 'Following your operating system.' : 'Set explicitly for this browser.' }}
                </p>
              </div>
            </div>
            <div class="rounded-xl border border-line p-3.5">
              <p class="text-[13px] font-medium text-ink">Palette</p>
              <p class="mt-0.5 text-[12px] text-muted">Chart series, validated for colour-vision deficiency in both themes.</p>
              <div class="mt-2.5 flex gap-1.5">
                @for (slot of slots; track slot) {
                  <span class="h-7 flex-1 rounded-lg" [style.background]="'var(--viz-' + slot + ')'" role="img" [attr.aria-label]="'Series ' + slot"></span>
                }
              </div>
            </div>
          </div>
        </ui-card>

        <ui-card heading="Connection" subheading="Where this build sends its requests" icon="database">
          <dl class="space-y-3 text-[13px]">
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Data source</dt>
              <dd><ui-badge tone="pos">Live API</ui-badge></dd>
            </div>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Base URL</dt>
              <dd class="truncate font-mono text-[12px] text-brand-text">{{ apiBaseUrl }}</dd>
            </div>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Environment</dt>
              <dd class="truncate font-mono text-[12px] text-brand-text">{{ environment }} → {{ apiTarget }}</dd>
            </div>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Status</dt>
              <dd class="flex items-center gap-2" aria-live="polite">
                @switch (health().state) {
                  @case ('checking') { <span class="text-faint">Checking…</span> }
                  @case ('ok') { <ui-badge tone="pos">{{ health().text }}</ui-badge> }
                  @case ('down') { <ui-badge tone="neg">{{ health().text }}</ui-badge> }
                }
                <button type="button" class="text-[12px] font-medium text-brand-text hover:underline" (click)="checkHealth()">Recheck</button>
              </dd>
            </div>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Signed in as</dt>
              <dd class="font-medium text-ink">{{ user()?.displayName }}</dd>
            </div>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-muted">Role</dt>
              <dd class="font-medium text-ink">{{ user()?.role }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-[12.5px] leading-relaxed text-muted">
            Requests go to this site's own <code class="font-mono text-brand-text">/api</code> path, and the web server forwards them to the
            POS API.
          </p>
        </ui-card>

        <ui-card heading="Contact the team" subheading="Posts to the ContactMail endpoint" icon="mail">
          <form class="space-y-4" (submit)="sendMail($event)">
            <div class="grid gap-4 sm:grid-cols-2">
              <ui-field label="Your name" for="ct-name" [required]="true">
                <input id="ct-name" type="text" class="ctl" [value]="name()" (input)="name.set($any($event.target).value)" />
              </ui-field>
              <ui-field label="Phone" for="ct-phone" [required]="true">
                <input id="ct-phone" type="tel" class="ctl" autocomplete="tel" [value]="phone()" (input)="phone.set($any($event.target).value)" />
              </ui-field>
              <ui-field label="Email" for="ct-email">
                <input id="ct-email" type="email" class="ctl" autocomplete="email" [value]="email()" (input)="email.set($any($event.target).value)" />
              </ui-field>
              <ui-field label="Subject" for="ct-subject">
                <input id="ct-subject" type="text" class="ctl" [value]="subject()" (input)="subject.set($any($event.target).value)" />
              </ui-field>
            </div>
            <ui-field label="Message" for="ct-message" [required]="true">
              <textarea id="ct-message" class="ctl" rows="3" [value]="message()" (input)="message.set($any($event.target).value)"></textarea>
            </ui-field>
            <ui-button
              type="submit"
              variant="primary"
              icon="mail"
              [loading]="sending()"
              [disabled]="!name().trim() || !phone().trim() || !message().trim()"
            >
              Send message
            </ui-button>
          </form>
        </ui-card>

        <ui-card heading="Print letterhead" subheading="Heads every invoice, voucher, statement and report" icon="printer">
          <div class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              <ui-field label="Business name" for="lh-name" [required]="true">
                <input id="lh-name" type="text" class="ctl" [value]="head().name" (input)="setHeadField('name', $any($event.target).value)" />
              </ui-field>
              <ui-field label="Phone" for="lh-phone">
                <input id="lh-phone" type="tel" class="ctl" [value]="head().phone" (input)="setHeadField('phone', $any($event.target).value)" />
              </ui-field>
              <ui-field label="Address" for="lh-address" class="sm:col-span-2">
                <input
                  id="lh-address"
                  type="text"
                  class="ctl"
                  placeholder="Street, area, city"
                  [value]="head().address"
                  (input)="setHeadField('address', $any($event.target).value)"
                />
              </ui-field>
              <ui-field label="Email" for="lh-email">
                <input id="lh-email" type="email" class="ctl" [value]="head().email" (input)="setHeadField('email', $any($event.target).value)" />
              </ui-field>
              <ui-field label="Footer note" for="lh-footer" hint="Printed small at the foot of every page.">
                <input
                  id="lh-footer"
                  type="text"
                  class="ctl"
                  [value]="head().footerNote"
                  (input)="setHeadField('footerNote', $any($event.target).value)"
                />
              </ui-field>
            </div>
            <p class="text-[12.5px] leading-relaxed text-muted">
              Stored in this browser. Every “Print / PDF” button prints through the browser’s own dialog, so “Save as PDF” is the destination
              to pick.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-button variant="primary" icon="save" (pressed)="saveLetterhead()">Save letterhead</ui-button>
              <ui-button variant="outline" icon="printer" (pressed)="printSample()">Print a sample</ui-button>
              <ui-button variant="ghost" icon="refresh" (pressed)="resetLetterhead()">Reset</ui-button>
            </div>
          </div>
        </ui-card>

        <ui-card heading="Session" subheading="Sign out here, or on every device" icon="lock">
          <div class="space-y-3">
            <p class="text-[13px] leading-relaxed text-muted">
              Signing out clears the stored token and refresh token, and revokes the refresh token on the server.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-button variant="danger" icon="logout" (pressed)="signOut()">Sign out</ui-button>
              @if (!isGuest) {
                <ui-button variant="outline" icon="lock" [loading]="signingOutAll()" (pressed)="signOutEverywhere()">
                  Sign out of all devices
                </ui-button>
              }
            </div>
          </div>
        </ui-card>
      </div>
    </div>
  `,
})
export class SettingsPage {
  protected readonly themeOptions = THEME_OPTIONS;
  protected readonly slots = [1, 2, 3, 4, 5, 6];
  protected readonly apiBaseUrl = config.apiBaseUrl;
  protected readonly environment = config.environment;
  protected readonly apiTarget = config.apiTarget;

  protected readonly user = watch(session, (state) => state?.user ?? null);
  protected readonly preference = watch(themePreference);
  private readonly system = watch(systemDark);
  protected readonly dark = computed(() => isDark(this.preference(), this.system()));

  protected readonly name = signal(session.get()?.user.displayName ?? '');
  protected readonly phone = signal('');
  constructor() {
    void this.checkHealth();
  }

  /** `GET /p/T`: is the API up, and can it reach its database? */
  protected readonly health = signal<{ state: 'checking' | 'ok' | 'down'; text: string }>({ state: 'checking', text: '' });
  protected readonly email = signal('');
  protected readonly subject = signal('Enquiry');
  protected readonly message = signal('');
  protected readonly sending = signal(false);
  protected readonly head = signal<Letterhead>(print.loadLetterhead());

  protected setTheme(value: ThemePreference): void {
    themePreference.set(value);
  }

  protected setHeadField<K extends keyof Letterhead>(key: K, value: Letterhead[K]): void {
    this.head.update((current) => ({ ...current, [key]: value }));
  }

  protected saveLetterhead(quiet = false): void {
    print.saveLetterhead(this.head());
    if (!quiet) toast.success('Letterhead saved', 'Every printed document now carries these details.');
  }

  protected resetLetterhead(): void {
    print.resetLetterhead();
    this.head.set(print.loadLetterhead());
    toast.info('Letterhead reset', 'Back to the workspace defaults.');
  }

  /** Saves, then prints a page laid out exactly as the reports will be. */
  protected printSample(): void {
    this.saveLetterhead(true);
    print.report({
      title: 'Letterhead sample',
      subtitle: 'A page laid out exactly as your reports will be',
      filename: 'letterhead-sample',
      filters: [{ label: 'Signed in as', value: this.user()?.displayName ?? 'Guest' }],
      summary: [
        { label: 'Money column', value: '৳ 12,450.00' },
        { label: 'Count column', value: '128' },
      ],
      sections: [
        {
          heading: 'Sample rows',
          rows: [
            { Document: 'BLI-000101', Party: 'City General Hospital', Quantity: 3, Amount: 4250.5 },
            { Document: 'BLI-000102', Party: 'Walk-in customer', Quantity: 1, Amount: 899 },
            { Document: 'BLI-000103', Party: 'Popular Diagnostic Centre', Quantity: 12, Amount: 7300.5 },
          ],
          totals: { Quantity: 16, Amount: 12450 },
        },
      ],
    });
  }

  protected async sendMail(event: Event): Promise<void> {
    event.preventDefault();
    this.sending.set(true);
    try {
      await posApi.contactMail({
        fullName: this.name().trim(),
        phone: this.phone().trim(),
        email: this.email().trim() || undefined,
        subject: this.subject().trim() || undefined,
        message: this.message().trim(),
      });
      toast.success('Message sent', 'The team will get back to you.');
      this.message.set('');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.sending.set(false);
    }
  }

  protected async checkHealth(): Promise<void> {
    this.health.set({ state: 'checking', text: '' });
    try {
      const status = await posApi.health();
      const apiOk = /ok/i.test(status?.api ?? '');
      const dbOk = /ok/i.test(status?.database ?? '');
      this.health.set(
        apiOk && dbOk
          ? { state: 'ok', text: 'API and database OK' }
          : { state: 'down', text: [status?.api || 'API: no answer', status?.database || 'Database: no answer'].join(' · ') },
      );
    } catch {
      this.health.set({ state: 'down', text: 'API unreachable' });
    }
  }

  protected signOut(): void {
    auth.logout();
  }

  /** Guests hold no refresh token, so there is nothing to revoke. */
  protected readonly isGuest = session.get()?.user.role === 'Guest';
  protected readonly signingOutAll = signal(false);

  /** Ends every session this user has, e.g. after a lost or shared device. */
  protected async signOutEverywhere(): Promise<void> {
    const ok = await confirm.ask({
      title: 'Sign out of all devices?',
      message: 'Every browser and till signed in as you is signed out within 15 minutes, including this one, which signs out now.',
      confirmLabel: 'Sign out everywhere',
      tone: 'danger',
    });
    if (!ok) return;
    this.signingOutAll.set(true);
    try {
      await auth.logoutAll();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.signingOutAll.set(false);
    }
  }
}
