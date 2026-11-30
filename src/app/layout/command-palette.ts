import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { documentKind, locateDocument } from '@/lib/document-lookup';
import { watch } from '@/lib/store';
import { UiAutofocus } from '../shared/directives/motion';
import { UiIcon } from '@/ui/icon';
import { paletteOpen } from './layout-state';
import { commandsFor, navigation, type CommandEntry } from './navigation';

const LIST_ID = 'command-palette-results';

/** ⌘K / Ctrl-K launcher over every destination in the workspace, and over saved documents by number. */
@Component({
  selector: 'app-command-palette',
  imports: [UiIcon, UiAutofocus],
  template: `
    @if (open()) {
      <div class="animate-fade fixed inset-0 z-[90] bg-black/55 px-4 pt-[12vh]" (click)="close()">
        <div
          class="menu-in mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-float"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          (click)="$event.stopPropagation()"
        >
          <div class="flex items-center gap-3 border-b border-line px-4">
            <ui-icon name="search" [size]="18" class="text-faint" />
            <input
              uiAutofocus
              type="text"
              class="h-14 w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
              placeholder="Search screens, or type a document number (BLI…, PI…, RC…)"
              role="combobox"
              aria-expanded="true"
              [attr.aria-controls]="listId"
              [attr.aria-activedescendant]="active() < 0 ? listId + '-doc' : results().length ? listId + '-option-' + active() : null"
              [value]="query()"
              (input)="onQuery($event)"
              (keydown)="onKey($event)"
              aria-label="Search screens or documents"
            />
            <kbd class="rounded border border-line px-1.5 py-0.5 text-[10.5px] text-faint">esc</kbd>
          </div>

          <ul [id]="listId" class="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Screens and documents">
            @if (doc(); as kind) {
              <li role="none">
                <button
                  type="button"
                  role="option"
                  [id]="listId + '-doc'"
                  [attr.aria-selected]="active() < 0"
                  [class]="
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ' +
                    (active() < 0 ? 'bg-brand-soft' : 'hover:bg-surface-2')
                  "
                  (mouseenter)="active.set(-1)"
                  (click)="openDocument()"
                >
                  <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                    <ui-icon name="receipt" [size]="16" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-mono text-[13.5px] font-medium text-ink">Open {{ query().trim().toUpperCase() }}</span>
                    <span class="block truncate text-[11.5px]" [class]="docStatus() === 'missing' ? 'text-neg' : 'text-faint'" aria-live="polite">
                      @switch (docStatus()) {
                        @case ('busy') { Looking it up… }
                        @case ('missing') { No {{ kind.label.toLowerCase() }} has this number. }
                        @default { {{ kind.label }} · find it in its list }
                      }
                    </span>
                  </span>
                  @if (active() < 0) {
                    <ui-icon name="arrowRight" [size]="15" class="text-brand-text" />
                  }
                </button>
              </li>
            }
            @for (entry of results(); track entry.path; let i = $index) {
              <li role="none">
                <button
                  type="button"
                  role="option"
                  [id]="listId + '-option-' + i"
                  [attr.aria-selected]="i === active()"
                  [class]="
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ' +
                    (i === active() ? 'bg-brand-soft' : 'hover:bg-surface-2')
                  "
                  (mouseenter)="active.set(i)"
                  (click)="go(entry)"
                >
                  <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                    <ui-icon [name]="entry.icon" [size]="16" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[13.5px] font-medium text-ink">{{ entry.label }}</span>
                    <span class="block truncate text-[11.5px] text-faint">{{ entry.group }}</span>
                  </span>
                  @if (i === active()) {
                    <ui-icon name="arrowRight" [size]="15" class="text-brand-text" />
                  }
                </button>
              </li>
            } @empty {
              @if (!doc()) {
                <li role="none" class="px-3 py-10 text-center text-[13px] text-faint">Nothing matches “{{ query() }}”.</li>
              }
            }
          </ul>
        </div>
      </div>
    }
  `,
  host: {
    '(document:keydown)': 'onGlobalKey($event)',
  },
})
export class AppCommandPalette {
  private readonly router = inject(Router);
  protected readonly listId = LIST_ID;
  protected readonly open = watch(paletteOpen);
  protected readonly query = signal('');
  protected readonly active = signal(0);
  private readonly sections = navigation();
  private readonly commands = computed(() => commandsFor(this.sections()));
  /** The document kind when the query is a document number (`BLI26110001`). */
  protected readonly doc = computed(() => documentKind(this.query()));
  protected readonly docStatus = signal<'idle' | 'busy' | 'missing'>('idle');

  protected readonly results = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return needle
      ? this.commands()
          .filter((entry) => `${entry.label} ${entry.group}`.toLowerCase().includes(needle))
          .slice(0, 20)
      : this.commands().slice(0, 8);
  });

  protected onGlobalKey(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.query.set('');
      this.active.set(0);
      paletteOpen.set(!paletteOpen.get());
    }
  }

  protected onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.docStatus.set('idle');
    this.active.set(this.doc() ? -1 : 0);
  }

  protected close(): void {
    paletteOpen.set(false);
    this.query.set('');
    this.active.set(0);
    this.docStatus.set('idle');
  }

  /** Looks the number up and opens its list, filtered to it. */
  protected async openDocument(): Promise<void> {
    if (this.docStatus() === 'busy') return;
    this.docStatus.set('busy');
    try {
      const link = await locateDocument(this.query());
      this.close();
      void this.router.navigate([link.path], { queryParams: link.queryParams });
    } catch {
      this.docStatus.set('missing');
    }
  }

  protected go(entry: CommandEntry): void {
    this.close();
    void this.router.navigateByUrl(entry.path);
  }

  protected onKey(event: KeyboardEvent): void {
    const results = this.results();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.active.update((i) => Math.min(i + 1, results.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.active.update((i) => Math.max(i - 1, this.doc() ? -1 : 0));
        break;
      case 'Enter': {
        event.preventDefault();
        if (this.active() < 0) {
          void this.openDocument();
          break;
        }
        const entry = results[this.active()];
        if (entry) this.go(entry);
        break;
      }
      case 'Escape':
        event.preventDefault();
        this.close();
        break;
    }
  }
}
