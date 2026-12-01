import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item } from '@/lib/models';
import { PosTerminalPage } from './pos-terminal';

/** An empty catalogue must not read as "your search matched nothing" (KNOWN_ISSUES B10). */

const ITEM = { id: 1, code: 'AN-001', name: 'Analyser', model: 'X', categoryId: 2, salesPrice: 100 } as Item;

async function render(items: Item[], search = ''): Promise<string> {
  lookupStore.set((state) => ({ ...state, items, ready: true }));
  const fixture = TestBed.createComponent(PosTerminalPage);
  (fixture.componentInstance as unknown as { search: { set(v: string): void } }).search.set(search);
  await fixture.whenStable();
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

beforeEach(() => {
  vi.spyOn(lookups, 'ensure').mockResolvedValue(undefined);
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
});

afterEach(() => vi.restoreAllMocks());

describe('POS catalogue empty states', () => {
  it('explains an empty catalogue for a user without the super-admin claim', async () => {
    const text = await render([]);
    expect(text).toContain('No items to sell');
    expect(text).toContain('only the items it registered');
    expect(text).not.toContain('Nothing matches that search');
  });

  it('keeps the no-match message when items exist but the search finds none', async () => {
    const text = await render([ITEM], 'zzz');
    expect(text).toContain('Nothing matches that search');
    expect(text).not.toContain('No items to sell');
  });
});
