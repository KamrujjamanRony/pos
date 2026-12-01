import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { confirmLeave, type HoldsUnsavedWork } from './leave-guard';

const run = (screen: HoldsUnsavedWork | null) =>
  confirmLeave(screen as HoldsUnsavedWork, {} as ActivatedRouteSnapshot, {} as RouterStateSnapshot, {} as RouterStateSnapshot);

afterEach(() => vi.restoreAllMocks());

describe('confirmLeave', () => {
  it('lets a screen without unsaved work go without asking', () => {
    const ask = vi.spyOn(confirm, 'ask');
    expect(run({ hasUnsavedWork: () => false })).toBe(true);
    expect(run(null)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks before discarding a draft and follows the answer', async () => {
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const draft = { hasUnsavedWork: () => true };
    expect(await run(draft)).toBe(false);
    expect(await run(draft)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[0][0]).toMatchObject({ title: 'Discard this draft?', confirmLabel: 'Discard' });
  });
});
