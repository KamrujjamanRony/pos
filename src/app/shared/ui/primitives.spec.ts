import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UiField } from './primitives';

/** A screen reader must read a field's error or hint with the control (WCAG 1.3.1, 3.3.1). */

@Component({
  imports: [UiField],
  template: `
    <ui-field label="Username" for="username" [error]="error()" [hint]="hint()">
      <input id="username" aria-describedby="external-note" />
    </ui-field>
    <p id="external-note">Set elsewhere</p>
  `,
})
class Host {
  readonly error = signal('');
  readonly hint = signal('');
}

async function setup() {
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
  const update = async (error: string, hint: string) => {
    fixture.componentInstance.error.set(error);
    fixture.componentInstance.hint.set(hint);
    await fixture.whenStable();
  };
  return { fixture, input, update };
}

describe('ui-field message link', () => {
  it('links the error to the control and keeps existing descriptions', async () => {
    const { fixture, input, update } = await setup();
    expect(input.getAttribute('aria-describedby')).toBe('external-note');

    await update('Enter your username.', '');
    expect(input.getAttribute('aria-describedby')).toBe('external-note username-message');
    const message = (fixture.nativeElement as HTMLElement).querySelector('#username-message');
    expect(message?.textContent?.trim()).toBe('Enter your username.');
  });

  it('links a hint, and removes the link when no message is shown', async () => {
    const { input, update } = await setup();
    await update('', 'Letters and digits only.');
    expect(input.getAttribute('aria-describedby')).toBe('external-note username-message');

    await update('', '');
    expect(input.getAttribute('aria-describedby')).toBe('external-note');
  });
});
