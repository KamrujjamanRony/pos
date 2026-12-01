import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { documentKind, documentLink, DocumentLookupError, findDocument, type DocumentSummary } from '@/lib/document-lookup';
import { money, prettyDate } from '@/lib/format';
import { access, allows } from '@/lib/permissions';
import { watch } from '@/lib/store';
import { UiAutofocus } from '../shared/directives/motion';
import { UiIcon } from '@/ui/icon';
import { closePalette, openPalette, paletteOpen } from './layout-state';
import { commandsFor, navigation, type CommandEntry } from './navigation';

const LIST_ID = 'command-palette-results';
/** Lines shown in the preview before "and N more". */
const PREVIEW_LINES = 6;

type DocStatus = 'idle' | 'busy' | 'missing' | 'error';

/**
 * ⌘K / Ctrl-K launcher over every destination in the workspace, and over saved
 * documents by number: typing `BLI26110001` (or PI, SR, PR, ST, FT, DP, WD, LN,
 * RC, PY) looks the document up and previews it here, with Edit (when the
 * user's grants allow it), Print and Show in list.
 */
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
          (keydown.escape)="onEscape($event)"
        >
          @if (preview(); as doc) {
            <!-- A found document: its summary and what can be done with it. -->
            <div class="border-b border-line px-5 py-4">
              <div class="flex items-start gap-3">
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text">
                  <ui-icon name="receipt" [size]="17" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="text-[11.5px] font-medium tracking-wide text-faint uppercase">{{ doc.kind.label }}</p>
                  <h2 class="font-mono text-[16px] font-semibold text-ink">{{ doc.number }}</h2>
                  <p class="truncate text-[13px] text-muted">
                    {{ doc.date ? prettyDate(doc.date) : '' }}{{ doc.date && doc.party ? ' · ' : '' }}{{ doc.party }}
                  </p>
                </div>
              </div>
              @if (doc.facts.length) {
                <p class="mt-2 text-[12px] text-faint">{{ doc.facts.join(' · ') }}</p>
              }
            </div>

            <div class="max-h-[46vh] space-y-3 overflow-y-auto px-5 py-4">
              @if (doc.figures.length) {
                <dl class="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-3">
                  @for (figure of doc.figures; track figure.label) {
                    <div>
                      <dt class="text-[11.5px] text-faint">{{ figure.label }}</dt>
                      <dd class="num font-medium text-ink">{{ money(figure.value) }}</dd>
                    </div>
                  }
                </dl>
              }
              @if (doc.lines.length) {
                <table class="w-full text-[12.5px]">
                  <caption class="sr-only">Lines</caption>
                  <thead>
                    <tr class="text-left text-[11px] text-faint uppercase">
                      <th scope="col" class="py-1 font-medium">Line</th>
                      <th scope="col" class="py-1 text-right font-medium">Qty</th>
                      <th scope="col" class="py-1 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of doc.lines.slice(0, previewLines); track $index) {
                      <tr class="border-t border-line">
                        <td class="py-1.5 pr-2 text-ink">{{ line.label }}</td>
                        <td class="num py-1.5 text-right text-muted">{{ line.quantity ?? '—' }}</td>
                        <td class="num py-1.5 text-right text-ink">{{ line.amount === null ? '—' : money(line.amount) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                @if (doc.lines.length > previewLines) {
                  <p class="text-[12px] text-faint">and {{ doc.lines.length - previewLines }} more lines</p>
                }
              }
              @if (doc.remarks) {
                <p class="text-[12.5px] text-muted"><span class="text-faint">Remarks:</span> {{ doc.remarks }}</p>
              }
            </div>

            <div class="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
              <!-- Focus lands on the first action: Edit when allowed, otherwise Print. -->
              @if (canEdit()) {
                <button type="button" class="cp-action cp-primary" uiAutofocus (click)="act('edit')">
                  <ui-icon name="edit" [size]="15" /> Edit
                </button>
                <button type="button" class="cp-action" (click)="act('print')">
                  <ui-icon name="printer" [size]="15" /> Print
                </button>
              } @else {
                <button type="button" class="cp-action" uiAutofocus (click)="act('print')">
                  <ui-icon name="printer" [size]="15" /> Print
                </button>
              }
              <button type="button" class="cp-action" (click)="act('view')">
                <ui-icon name="list" [size]="15" /> Show in list
              </button>
              <button type="button" class="cp-action ml-auto" (click)="back()">
                <ui-icon name="arrowLeft" [size]="15" /> Back
              </button>
            </div>
          } @else {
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
                      <span
                        class="block truncate text-[11.5px]"
                        [class]="docStatus() === 'missing' || docStatus() === 'error' ? 'text-neg' : active() < 0 ? 'text-muted' : 'text-faint'"
                        aria-live="polite"
                      >
                        @switch (docStatus()) {
                          @case ('busy') { Looking it up… }
                          @case ('missing') { {{ docError() }} }
                          @case ('error') { {{ docError() }} }
                          @default { {{ kind.label }} · details, edit and print }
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
                      <!-- faint on the selected row's brand-soft fill is 4.15:1 in dark; muted passes. -->
                      <span class="block truncate text-[11.5px]" [class]="i === active() ? 'text-muted' : 'text-faint'">{{ entry.group }}</span>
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
          }
        </div>
      </div>
    }
  `,
  styles: `
    .cp-action {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      height: 2.1rem;
      padding: 0 0.8rem;
      border-radius: 0.6rem;
      border: 1px solid var(--color-line);
      font-size: 13px;
      font-weight: 500;
      color: var(--color-ink);
    }
    .cp-action:hover {
      background: var(--color-surface-2);
    }
    .cp-action:focus-visible {
      outline: 2px solid var(--color-brand);
      outline-offset: 2px;
    }
    .cp-primary {
      border-color: transparent;
      background: var(--color-brand);
      color: white;
    }
    .cp-primary:hover {
      background: var(--color-brand);
      filter: brightness(1.1);
    }
  `,
  host: {
    '(document:keydown)': 'onGlobalKey($event)',
  },
})
export class AppCommandPalette {
  private readonly router = inject(Router);
  protected readonly listId = LIST_ID;
  protected readonly previewLines = PREVIEW_LINES;
  protected readonly money = money;
  protected readonly prettyDate = prettyDate;
  protected readonly open = watch(paletteOpen);
  private readonly grants = watch(access);
  protected readonly query = signal('');
  protected readonly active = signal(0);
  private readonly sections = navigation();
  private readonly commands = computed(() => commandsFor(this.sections()));

  /** The document kind when the query is a document number (`BLI26110001`). */
  protected readonly doc = computed(() => documentKind(this.query()));
  protected readonly docStatus = signal<DocStatus>('idle');
  protected readonly docError = signal('');
  /** The document found for the query, shown in place of the results. */
  protected readonly preview = signal<DocumentSummary | null>(null);
  /** Documents already fetched while the app is open: the same number is not asked for twice. */
  private readonly found = new Map<string, DocumentSummary>();

  protected readonly canEdit = computed(() => {
    const doc = this.preview();
    return !!doc && allows(this.grants(), doc.kind.menu, 'edit');
  });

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
      if (paletteOpen.get()) this.close();
      else openPalette();
    }
  }

  protected onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.docStatus.set('idle');
    this.active.set(this.doc() ? -1 : 0);
  }

  /** Escape steps back from a preview to the search; from the search it closes. */
  protected onEscape(event: Event): void {
    event.preventDefault();
    if (this.preview()) this.back();
    else this.close();
  }

  protected close(restoreFocus = true): void {
    closePalette(restoreFocus);
    this.query.set('');
    this.active.set(0);
    this.docStatus.set('idle');
    this.preview.set(null);
  }

  protected back(): void {
    this.preview.set(null);
    this.active.set(this.doc() ? -1 : 0);
  }

  /** Looks the number up (once) and shows its preview, or says why it could not. */
  protected async openDocument(): Promise<void> {
    if (this.docStatus() === 'busy') return;
    const number = this.query().trim().toUpperCase();
    const cached = this.found.get(number);
    if (cached) {
      this.preview.set(cached);
      return;
    }
    this.docStatus.set('busy');
    try {
      const doc = await findDocument(number);
      this.found.set(number, doc);
      // The query may have changed while the lookup ran.
      if (this.query().trim().toUpperCase() !== number) return;
      this.docStatus.set('idle');
      this.preview.set(doc);
    } catch (error) {
      this.docStatus.set(error instanceof DocumentLookupError && error.notFound ? 'missing' : 'error');
      this.docError.set(error instanceof Error ? error.message : 'Could not look it up.');
    }
  }

  /** Opens the document's screen to view, edit or print it. */
  protected act(action: 'view' | 'edit' | 'print'): void {
    const doc = this.preview();
    if (!doc) return;
    // Saved documents change when edited; look them up afresh next time.
    if (action === 'edit') this.found.delete(doc.number);
    const link = documentLink(doc, action);
    this.close(false);
    void this.router.navigate([link.path], { queryParams: link.queryParams });
  }

  protected go(entry: CommandEntry): void {
    this.close(false);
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
    }
  }
}
