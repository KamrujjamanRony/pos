import { describe, expect, it } from 'vitest';
import { invoiceTotals } from './invoice-totals';

describe('invoiceTotals (the API rules for SalesEntry)', () => {
  it('matches the server for the demo invoice BLI26110001', () => {
    // 1 × 1,050,000 + 5 × 3,000, discount 5,000 Tk, received 500,000.
    // The API echoed: total 1,065,000 · discountAmount 5,000 · netTotal 1,060,000 · totalDue 560,000.
    const totals = invoiceTotals(
      [
        { salesPrice: 1050000, quantity: 1 },
        { salesPrice: 3000, quantity: 5 },
      ],
      5000,
      'Tk',
      500000,
    );
    expect(totals).toMatchObject({ total: 1065000, discountAmount: 5000, netTotal: 1060000, received: 500000, totalDue: 560000, problems: [] });
  });

  it('takes a percent discount off the total, rounded to 2 decimals', () => {
    const totals = invoiceTotals([{ salesPrice: 333.33, quantity: 3 }], 12.5, 'Percent', 0);
    expect(totals.total).toBe(999.99);
    expect(totals.discountAmount).toBe(125); // 124.99875 → 125.00
    expect(totals.netTotal).toBe(874.99);
    expect(totals.totalDue).toBe(874.99);
  });

  it('rounds each line, keeping 3 decimals of quantity, then sums', () => {
    const totals = invoiceTotals(
      [
        { salesPrice: 10.005, quantity: 1 },
        { salesPrice: 10.005, quantity: 1 },
      ],
      0,
      'Tk',
      0,
    );
    expect(totals.lineTotals).toEqual([10.01, 10.01]);
    expect(totals.total).toBe(20.02);
    expect(invoiceTotals([{ salesPrice: 100, quantity: 1.23456 }], 0, 'Tk', 0).total).toBe(123.5); // quantity keeps 3 dp: 1.235
  });

  it('flags a discount the API would refuse', () => {
    expect(invoiceTotals([{ salesPrice: 100, quantity: 1 }], 150, 'Tk', 0).problems).toEqual(['INVALID_DISCOUNT']);
    expect(invoiceTotals([{ salesPrice: 100, quantity: 1 }], 101, 'Percent', 0).problems).toEqual(['INVALID_DISCOUNT']);
    expect(invoiceTotals([{ salesPrice: 100, quantity: 1 }], 100, 'Percent', 0).problems).toEqual([]);
  });

  it('flags overpayment on the invoice form, but gives change at the POS', () => {
    const form = invoiceTotals([{ salesPrice: 3000, quantity: 1 }], 0, 'Tk', 3500);
    expect(form.problems).toEqual(['INVALID_PAYMENT']);
    const pos = invoiceTotals([{ salesPrice: 3000, quantity: 1 }], 0, 'Tk', 3500, true);
    expect(pos).toMatchObject({ received: 3000, change: 500, totalDue: 0, problems: [] });
  });

  it('leaves the unpaid part due (credit sale)', () => {
    expect(invoiceTotals([{ salesPrice: 3000, quantity: 1 }], 0, 'Tk', 2000, true)).toMatchObject({ received: 2000, change: 0, totalDue: 1000 });
    expect(invoiceTotals([{ salesPrice: 3000, quantity: 1 }], 0, 'Tk', 0)).toMatchObject({ received: 0, totalDue: 3000 });
  });

  it('flags negative amounts', () => {
    expect(invoiceTotals([{ salesPrice: -1, quantity: 1 }], 0, 'Tk', 0).problems).toContain('NEGATIVE');
    expect(invoiceTotals([{ salesPrice: 1, quantity: 1 }], -5, 'Tk', 0).problems).toContain('NEGATIVE');
  });

  it('handles an empty cart', () => {
    expect(invoiceTotals([], 0, 'Tk', 0)).toMatchObject({ total: 0, netTotal: 0, totalDue: 0, problems: [] });
  });
});
