import { describe, expect, it } from 'vitest';
import { editableAllocations } from './settlement';

const open = (documentId: number, dueAmount: number, documentDate = '2026-11-01') => ({
  documentId,
  documentNo: `BLI${documentId}`,
  documentDate,
  netAmount: 1000,
  paidAmount: 1000 - dueAmount,
  dueAmount,
});

describe('editableAllocations', () => {
  it('adds the voucher’s own allocation back to an invoice still open', () => {
    const rows = editableAllocations([open(1, 460)], [{ documentId: 1, documentNo: 'BLI1', amount: 100 }]);
    expect(rows).toEqual([{ ...open(1, 560), applied: 100 }]);
  });

  it('brings back an invoice the voucher settled in full (Outstanding leaves it out)', () => {
    const rows = editableAllocations(
      [open(2, 300, '2026-11-05')],
      [{ documentId: 1, documentNo: 'BLI1', documentDate: '2026-11-01', netAmount: 900, amount: 400 }],
    );
    expect(rows.map((row) => [row.documentId, row.dueAmount, row.applied])).toEqual([
      [1, 400, 400],
      [2, 300, 0],
    ]);
    expect(rows[0].paidAmount).toBe(500);
  });

  it('leaves new vouchers and on-account lines alone', () => {
    expect(editableAllocations([open(1, 50)], [])).toEqual([{ ...open(1, 50), applied: 0 }]);
    expect(editableAllocations([], [{ documentId: null, amount: 70 }])).toEqual([]);
  });
});
