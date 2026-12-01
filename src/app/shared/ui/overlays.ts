import { Component, ElementRef, afterRenderEffect, computed, effect, input, model, viewChild } from '@angular/core';
import { confirm, pendingConfirm } from '@/lib/confirm';
import { watch } from '@/lib/store';
import { dismissToast, toasts, type Toast, type ToastTone } from '@/lib/toast';
import { UiButton } from './button';
import { IconName, UiIcon } from './icon';

const TOAST_STYLE: Record<ToastTone, { icon: IconName; ring: string; chip: string }> = {
  success: { icon: 'checkCircle', ring: 'border-l-pos', chip: 'bg-pos-soft text-pos' },
  error: { icon: 'alert', ring: 'border-l-neg', chip: 'bg-neg-soft text-neg' },
  warn: { icon: 'alert', ring: 'border-l-warn', chip: 'bg-warn-soft text-warn' },
  info: { icon: 'info', ring: 'border-l-info', chip: 'bg-info-soft text-info' },
};

/**
 * Keeps an overlay above any open modal <dialog>. A dialog lives in the
 * browser's top layer, which no z-index can beat, so the overlay joins the top
 * layer too. It re-enters only when a dialog has opened since it was last
 * shown: leaving the top layer hides it for a frame and restarts every child
 * animation, which made stacked toasts flash each time one came or went.
 */
function topLayer(element: () => HTMLElement | undefined, active: () => boolean, version: () => unknown): void {
  let shownOver = -1;
  afterRenderEffect(() => {
    version();
    const node = element();
    const on = active();
    if (!node || typeof node.showPopover !== 'function') return;
    try {
      const open = node.matches(':popover-open');
      if (!on) {
        if (open) node.hidePopover();
        shownOver = -1;
        return;
      }
      const dialogs = document.querySelectorAll('dialog[open]').length;
      if (open && dialogs <= shownOver) return;
      if (open) node.hidePopover();
      node.showPopover();
      shownOver = dialogs;
    } catch {
      /* popover unsupported — the z-index still applies */
    }
  });
}

/** Resets the user-agent [popover] box so utility classes position it. */
const POPOVER_RESET = 'm-0 max-h-none max-w-none overflow-visible border-0 bg-transparent text-inherit';

/** Stacked toasts in the corner. Mounted once, by the root component. */
@Component({
  selector: 'ui-toast-host',
  imports: [UiIcon],
  template: `
    <!-- Always in the page, so the first toast is announced even though the popover below opens with it. -->
    <div class="sr-only" aria-live="polite" aria-atomic="true">{{ announce().polite }}</div>
    <div class="sr-only" aria-live="assertive" aria-atomic="true">{{ announce().assertive }}</div>
    <div #region popover="manual" [class]="regionClass" role="region" aria-label="Notifications">
      @for (toast of list(); track toast.id) {
        <div
          [class]="'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-l-4 border-line bg-surface p-3.5 shadow-float ' + style(toast.tone).ring"
          [style.animation]="
            toast.leaving
              ? 'toast-out 0.22s cubic-bezier(0.4, 0, 1, 1) both'
              : 'toast-in 0.45s var(--ease-out-expo) both'
          "
        >
          <span [class]="'grid size-7 shrink-0 place-items-center rounded-lg ' + style(toast.tone).chip">
            <ui-icon [name]="style(toast.tone).icon" [size]="15" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-[13px] font-semibold text-ink">{{ toast.title }}</p>
            @if (toast.message) {
              <p class="mt-0.5 text-[12.5px] leading-snug text-muted">{{ toast.message }}</p>
            }
          </div>
          <button
            type="button"
            class="grid size-6 shrink-0 place-items-center rounded text-faint transition hover:text-ink"
            [attr.aria-label]="'Dismiss notification: ' + toast.title"
            (click)="dismiss(toast.id)"
          >
            <ui-icon name="close" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
})
export class UiToastHost {
  protected readonly list = watch(toasts);
  /** The newest toast of each urgency, as text for the screen-reader live regions. */
  protected readonly announce = computed(() => {
    const text = (toast: Toast | undefined) => (toast ? [toast.title, toast.message].filter(Boolean).join('. ') : '');
    const shown = this.list().filter((toast) => !toast.leaving);
    return {
      polite: text(shown.findLast((toast) => toast.tone !== 'error')),
      assertive: text(shown.findLast((toast) => toast.tone === 'error')),
    };
  });
  private readonly region = viewChild<ElementRef<HTMLElement>>('region');
  protected readonly regionClass = `${POPOVER_RESET} pointer-events-none fixed inset-x-0 top-auto bottom-0 z-[100] h-auto w-auto flex flex-col items-end gap-2 p-4 sm:top-0 sm:bottom-auto`;

  constructor() {
    topLayer(
      () => this.region()?.nativeElement,
      () => this.list().length > 0,
      () => this.list(),
    );
  }

  protected style(tone: ToastTone) {
    return TOAST_STYLE[tone];
  }

  protected dismiss(id: number): void {
    dismissToast(id);
  }
}

/** Renders whatever `confirm.ask()` is currently asking. */
@Component({
  selector: 'ui-confirm-host',
  imports: [UiButton, UiIcon],
  template: `
    <div #layer popover="manual" [hidden]="!pending()" [class]="pending() ? layerClass : ''" (click)="answer(false)">
      @if (pending(); as request) {
        <div
          #panel
          tabindex="-1"
          class="animate-pop w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-float outline-none"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
          (click)="$event.stopPropagation()"
        >
          <div class="flex items-start gap-3.5">
            <span
              [class]="
                'grid size-10 shrink-0 place-items-center rounded-xl ' +
                (request.tone === 'danger' ? 'bg-neg-soft text-neg' : 'bg-brand-soft text-brand-text')
              "
            >
              <ui-icon [name]="request.tone === 'danger' ? 'alert' : 'info'" [size]="19" />
            </span>
            <div class="min-w-0">
              <h2 id="confirm-title" class="text-[15px] font-semibold text-ink">{{ request.title }}</h2>
              <p id="confirm-message" class="mt-1 text-[13px] leading-relaxed text-muted">{{ request.message }}</p>
            </div>
          </div>
          <div class="mt-5 flex justify-end gap-2">
            <ui-button variant="ghost" (pressed)="answer(false)">{{ request.cancelLabel }}</ui-button>
            <ui-button [variant]="request.tone === 'danger' ? 'danger' : 'primary'" (pressed)="answer(true)">
              {{ request.confirmLabel }}
            </ui-button>
          </div>
        </div>
      }
    </div>
  `,
})
export class UiConfirmHost {
  protected readonly pending = watch(pendingConfirm);
  private readonly layer = viewChild<ElementRef<HTMLElement>>('layer');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  protected readonly layerClass = `${POPOVER_RESET} animate-fade fixed inset-0 z-[110] grid h-dvh w-dvw grid-cols-1 place-items-center bg-black/55 p-4`;

  constructor() {
    topLayer(
      () => this.layer()?.nativeElement,
      () => !!this.pending(),
      () => this.pending(),
    );

    effect((onCleanup) => {
      if (!this.pending()) return;
      const previous = document.activeElement as HTMLElement | null;
      requestAnimationFrame(() => this.panel()?.nativeElement.focus({ preventScroll: true }));
      // Escape means "no" — the same as Cancel and as clicking the backdrop.
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          confirm.answer(false);
        }
      };
      document.addEventListener('keydown', onKey, true);
      onCleanup(() => {
        document.removeEventListener('keydown', onKey, true);
        previous?.focus?.({ preventScroll: true });
      });
    });
  }

  protected answer(value: boolean): void {
    confirm.answer(value);
  }
}

export interface SegmentOption<T> {
  value: T;
  label: string;
  icon?: IconName;
}

/** Small segmented control with a sliding highlight. */
@Component({
  selector: 'ui-segmented',
  imports: [UiIcon],
  template: `
    <div
      class="relative inline-flex rounded-xl border border-line bg-surface-2 p-1"
      role="tablist"
      [attr.aria-label]="ariaLabel()"
    >
      <span
        class="absolute top-1 bottom-1 rounded-lg bg-surface shadow-soft transition-[left,width] duration-300"
        [style.left]="'calc(' + activeIndex() * (100 / options().length) + '% + 4px)'"
        [style.width]="'calc(' + 100 / options().length + '% - 8px)'"
        aria-hidden="true"
      ></span>
      @for (option of options(); track option.value) {
        <button
          type="button"
          role="tab"
          class="relative z-10 inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors"
          [class]="option.value === value() ? 'text-ink' : 'text-muted hover:text-ink'"
          [attr.aria-selected]="option.value === value()"
          [attr.tabindex]="option.value === value() ? null : -1"
          (click)="value.set(option.value)"
          (keydown)="onKey($event)"
        >
          @if (option.icon; as glyph) {
            <ui-icon [name]="glyph" [size]="15" />
          }
          {{ option.label }}
        </button>
      }
    </div>
  `,
  host: { class: 'inline-block' },
})
export class UiSegmented<T> {
  readonly options = input.required<readonly SegmentOption<T>[]>();
  readonly value = model.required<T>();
  readonly ariaLabel = input('View');

  protected readonly activeIndex = computed(() =>
    Math.max(0, this.options().findIndex((option) => option.value === this.value())),
  );

  /** Arrow keys move between tabs, as the tablist pattern requires. */
  protected onKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();

    const options = this.options();
    const next = (this.activeIndex() + step + options.length) % options.length;
    this.value.set(options[next].value);

    const buttons = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll('button');
    buttons?.[next]?.focus();
  }
}
