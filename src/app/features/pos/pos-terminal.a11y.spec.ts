import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item } from '@/lib/models';
import { PosTerminalPage } from './pos-terminal';

/** A scan or tap must be confirmed to screen-reader users without moving focus. */

const ITEM = { id: 1, code: 'AN-001', name: 'Analyser', model: 'X', categoryId: 2, salesPrice: 100 } as Item;

beforeEach(() => {
  vi.spyOn(lookups, 'ensure').mockResolvedValue(undefined);
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
});

afterEach(() => vi.restoreAllMocks());

describe('POS cart announcement', () => {
  it('announces each added item with the cart count and payable', async () => {
    lookupStore.set((state) => ({ ...state, items: [ITEM], ready: true }));
    const fixture = TestBed.createComponent(PosTerminalPage);
    await fixture.whenStable();
    const region = (fixture.nativeElement as HTMLElement).querySelector('p[aria-live="polite"]')!;
    expect(region.textContent?.trim()).toBe('');

    const page = fixture.componentInstance as unknown as { addToCart(item: Item): void };
    page.addToCart(ITEM);
    page.addToCart(ITEM);
    await fixture.whenStable();
    expect(region.textContent).toContain('Analyser added, 2 in cart.');
    expect(region.textContent).toMatch(/Payable .*200\.00\./);
  });
});
