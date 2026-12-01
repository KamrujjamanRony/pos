import { afterEach, describe, expect, it } from 'vitest';
import { closePalette, openPalette, paletteOpen } from './layout-state';

/** WCAG 2.4.3: closing the Ctrl+K palette puts focus back where it was. */

afterEach(() => (document.body.innerHTML = ''));

function button(): HTMLButtonElement {
  const el = document.createElement('button');
  document.body.appendChild(el);
  el.focus();
  return el;
}

describe('command palette focus', () => {
  it('returns focus to the opener when closed', () => {
    const opener = button();
    openPalette();
    expect(paletteOpen.get()).toBe(true);
    document.body.appendChild(document.createElement('input')).focus();
    closePalette(true);
    expect(paletteOpen.get()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus alone when the palette navigates, or the opener is gone', () => {
    button();
    openPalette();
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    closePalette(false);
    expect(document.activeElement).toBe(field);

    const gone = button();
    openPalette();
    gone.remove();
    expect(() => closePalette(true)).not.toThrow();
  });
});
