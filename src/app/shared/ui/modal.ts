import {
  Component,
  ElementRef,
  computed,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { UiIcon } from './icon';

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
} as const;

/** Longest exit animation in styles.css; the fallback if `animationend` never fires. */
const EXIT_MS = 240;

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Dialog built on the native `<dialog>` element, so focus trapping, the
 * backdrop, Escape-to-close and focus return come from the platform.
 * `variant="drawer"` slides in from the right for record detail panels.
 *
 * Closing plays an exit animation first: the dialog is marked `data-closing`,
 * and `close()` runs once the panel has animated out. Footer buttons go in an
 * element marked `modal-footer`; with none, the footer bar is not drawn.
 */
@Component({
  selector: 'ui-modal',
  imports: [UiIcon],
  template: `
    <dialog
      #dialog
      [class]="shellClass()"
      [attr.aria-label]="heading()"
      [attr.data-closing]="closing() || null"
      (cancel)="onCancel($event)"
      (pointerdown)="pressedBackdrop = $event.target === dialog"
      (click)="onBackdropClick($event)"
    >
      <div #panel [class]="panelClass()" [hidden]="!mounted()">
        <header class="flex items-start gap-3 border-b border-line px-5 py-4">
          <div class="min-w-0 flex-1">
            <h2 class="truncate text-[15px] font-semibold text-ink">{{ heading() }}</h2>
            @if (subheading()) {
              <p class="mt-0.5 truncate text-[13px] text-muted">{{ subheading() }}</p>
            }
          </div>
          <button
            type="button"
            class="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label="Close dialog"
            (click)="close()"
          >
            <ui-icon name="close" [size]="17" />
          </button>
        </header>

        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          <ng-content />
        </div>

        <footer
          class="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2/50 px-5 py-3.5 empty:hidden"
        ><ng-content select="[modal-footer]" /></footer>
      </div>
    </dialog>
  `,
  host: { class: 'contents' },
})
export class UiModal {
  readonly open = model(false);
  readonly heading = input('');
  readonly subheading = input('');
  readonly size = input<keyof typeof SIZES>('md');
  readonly variant = input<'center' | 'drawer'>('center');
  readonly dismissable = input(true);

  /** The user asked to close it (close button, Escape, backdrop). */
  readonly dismissed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly panel = viewChild.required<ElementRef<HTMLDivElement>>('panel');

  protected readonly mounted = signal(false);
  protected readonly closing = signal(false);
  /** Where the current press started: a drag that ends on the backdrop is not a backdrop click. */
  protected pressedBackdrop = false;

  protected readonly shellClass = computed(() => {
    const base = 'm-0 max-h-none max-w-none overflow-hidden overscroll-contain bg-transparent p-0 text-ink';
    return this.variant() === 'drawer'
      ? `${base} drawer fixed inset-0 flex h-full w-full justify-end`
      : // grid-cols-1 = minmax(0, 1fr): an implicit grid column grows to its content's max width,
        // so one long, unwrapped subheading used to push the panel past a phone's edge.
        `${base} fixed inset-0 grid h-full w-full grid-cols-1 place-items-center p-3 sm:p-4`;
  });

  protected readonly panelClass = computed(() => {
    const shared = 'modal-panel flex min-w-0 flex-col bg-surface shadow-float ring-1 ring-line';
    return this.variant() === 'drawer'
      ? `${shared} h-full w-full ${SIZES[this.size()]} rounded-l-2xl`
      : `${shared} max-h-[calc(100dvh-1.5rem)] w-full ${SIZES[this.size()]} rounded-2xl sm:max-h-[88dvh]`;
  });

  constructor() {
    effect((onCleanup) => {
      const open = this.open();
      const element = this.dialog().nativeElement;
      untracked(() => {
        if (open) {
          this.closing.set(false);
          this.mounted.set(true);
          if (!element.open) {
            element.showModal();
            // showModal() focuses the first focusable control (the close button);
            // a field marked data-autofocus is the better starting point.
            requestAnimationFrame(() =>
              element.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true }),
            );
          }
          return;
        }
        if (!element.open) return;

        const finish = () => {
          if (element.open) element.close();
          this.closing.set(false);
          this.mounted.set(false);
        };
        if (reducedMotion()) return finish();

        this.closing.set(true);
        const target = this.panel().nativeElement;
        const timer = window.setTimeout(finish, EXIT_MS + 60);
        const onEnd = (event: AnimationEvent) => {
          if (event.target === target) finish();
        };
        target.addEventListener('animationend', onEnd);
        onCleanup(() => {
          window.clearTimeout(timer);
          target.removeEventListener('animationend', onEnd);
        });
      });
    });
  }

  ngOnDestroy(): void {
    // Closing on destroy keeps a hidden route from holding the top layer.
    const element = this.dialog().nativeElement;
    if (element.open) element.close();
  }

  close(): void {
    this.open.set(false);
    this.dismissed.emit();
  }

  /** Escape and the platform's own dismiss gesture both land here first. */
  protected onCancel(event: Event): void {
    event.preventDefault();
    if (this.dismissable()) this.close();
  }

  protected onBackdropClick(event: MouseEvent): void {
    // The target is the <dialog> itself only when the backdrop was hit, and
    // only a press that also started there counts — not a text-selection drag.
    const hit = event.target === this.dialog().nativeElement && this.pressedBackdrop;
    this.pressedBackdrop = false;
    if (this.dismissable() && hit && !this.closing()) this.close();
  }
}
