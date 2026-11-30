import { Component, input, linkedSignal, model } from '@angular/core';

export interface NumberShape {
  /** Whole numbers only — quantities. */
  integer?: boolean;
  /** Allow a leading minus, e.g. an overdrawn opening balance. */
  negative?: boolean;
}

/** Keeps what a number field may hold: digits, one decimal point, and a leading minus where allowed. */
export function cleanNumber(text: string, { integer = false, negative = false }: NumberShape = {}): string {
  const minus = negative && text.trimStart().startsWith('-');
  let digits = text.replace(integer ? /[^\d]/g : /[^\d.]/g, '');
  const dot = digits.indexOf('.');
  if (dot !== -1) digits = digits.slice(0, dot + 1) + digits.slice(dot + 1).replace(/\./g, '');
  return (minus ? '-' : '') + digits;
}

/** The number a field's text stands for. Empty — or just `-` or `.` — is 0. */
export function parseNumber(text: string): number {
  const value = Number(text);
  return Number.isFinite(value) ? value : 0;
}

const display = (value: number) => (value ? String(value) : '');

/**
 * A plain text field for numbers. It starts empty rather than showing 0, takes
 * only numeric characters, and hands the form a number — 0 when left blank.
 *
 * `[(value)]` is always a number: an empty field reports 0, so payloads never
 * carry "" or NaN. Classes, ids and ARIA attributes go on the host's `ctl*`
 * inputs (`inputClass`, `inputId`, `ariaLabel`, …).
 */
@Component({
  selector: 'ui-number-input',
  template: `
    <input
      type="text"
      [class]="inputClass()"
      [attr.id]="inputId()"
      [attr.name]="name()"
      [attr.aria-label]="ariaLabel()"
      [attr.aria-invalid]="invalid() || null"
      [attr.placeholder]="placeholder()"
      [attr.inputmode]="integer() ? 'numeric' : 'decimal'"
      [attr.data-autofocus]="autofocus() ? '' : null"
      [disabled]="disabled()"
      [readOnly]="readonly()"
      autocomplete="off"
      [value]="text()"
      (input)="onInput($event)"
      (keydown)="keydown($event)"
    />
  `,
  host: { class: 'contents' },
})
export class UiNumberInput {
  readonly value = model<number>(0);
  readonly integer = input(false);
  readonly negative = input(false);
  readonly inputClass = input('ctl');
  readonly inputId = input<string | null>(null);
  readonly name = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);
  readonly placeholder = input<string | null>(null);
  readonly invalid = input(false);
  readonly disabled = input(false);
  readonly readonly = input(false);
  readonly autofocus = input(false);
  /** Lets a screen react to keys (e.g. Enter to add a line) without wrapping the field. */
  readonly keydownHandler = input<((event: KeyboardEvent) => void) | null>(null);

  /**
   * A value set from outside — a reset, a recalculated total, a clamp — replaces
   * the text; one the text already stands for (`1.` is 1) leaves the typing alone.
   */
  protected readonly text = linkedSignal<number, string>({
    source: () => Number(this.value()) || 0,
    computation: (numeric, previous) =>
      previous && parseNumber(previous.value) === numeric ? previous.value : display(numeric),
  });

  protected onInput(event: Event): void {
    const field = event.target as HTMLInputElement;
    const next = cleanNumber(field.value, { integer: this.integer(), negative: this.negative() });
    if (field.value !== next) field.value = next;
    this.text.set(next);
    this.value.set(parseNumber(next));
  }

  protected keydown(event: KeyboardEvent): void {
    this.keydownHandler()?.(event);
  }
}
