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

describe('invoiceTotals edge cases', () => {
  it('allows a flat discount equal to the total (net 0), refuses one cent more', () => {
    expect(invoiceTotals([{ salesPrice: 99.99, quantity: 1 }], 99.99, 'Tk', 0)).toMatchObject({ netTotal: 0, totalDue: 0, problems: [] });
    expect(invoiceTotals([{ salesPrice: 99.99, quantity: 1 }], 100, 'Tk', 0).problems).toEqual(['INVALID_DISCOUNT']);
  });

  it('does not drift on binary fractions (0.1 + 0.2)', () => {
    const totals = invoiceTotals(
      [
        { salesPrice: 0.1, quantity: 1 },
        { salesPrice: 0.2, quantity: 1 },
      ],
      0,
      'Tk',
      0.3,
    );
    expect(totals).toMatchObject({ total: 0.3, netTotal: 0.3, received: 0.3, totalDue: 0, problems: [] });
  });

  it('accepts exact payment on the invoice form and refuses a single extra cent', () => {
    expect(invoiceTotals([{ salesPrice: 1250.5, quantity: 2 }], 10, 'Percent', 2250.9).problems).toEqual([]);
    expect(invoiceTotals([{ salesPrice: 1250.5, quantity: 2 }], 10, 'Percent', 2250.91).problems).toEqual(['INVALID_PAYMENT']);
  });

  it('at the POS posts only the payable when more is tendered, even after a discount', () => {
    const pos = invoiceTotals([{ salesPrice: 1250.5, quantity: 2 }], 10, 'Percent', 3000, true);
    expect(pos).toMatchObject({ netTotal: 2250.9, received: 2250.9, change: 749.1, totalDue: 0, problems: [] });
  });

  it('still flags a bad discount at the POS, and posts nothing as received', () => {
    const pos = invoiceTotals([{ salesPrice: 100, quantity: 1 }], 150, 'Tk', 100, true);
    expect(pos.problems).toEqual(['INVALID_DISCOUNT']);
    expect(pos.received).toBe(0);
  });

  it('rounds fractional quantities to 3 decimals before pricing', () => {
    expect(invoiceTotals([{ salesPrice: 3, quantity: 0.3333 }], 0, 'Tk', 0).total).toBe(1); // 0.333 × 3 = 0.999 → 1.00
  });
});
