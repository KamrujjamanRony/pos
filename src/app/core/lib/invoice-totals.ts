import type { DiscountType } from "./models";

/**
 * Sales invoice totals, by the rules the API applies on save (docs, SalesEntry):
 *
 * | Box            | Rule                                                        |
 * |----------------|-------------------------------------------------------------|
 * | line `total`   | `quantity × salesPrice`                                     |
 * | `total`        | sum of the line totals                                      |
 * | discountAmount | `discount` when `Tk`, else `total × discount ÷ 100`         |
 * | `netTotal`     | `total − discountAmount`                                    |
 * | `totalDue`     | `netTotal − receiveAmount`                                  |
 *
 * Money rounds to 2 decimals, quantity keeps 3. The server is the authority (it
 * computes and echoes these back); this lets the screens show the same figures
 * before saving and catch what the server would refuse.
 */
export interface TotalsLine {
  salesPrice: number;
  quantity: number;
}

/** What the API would refuse, by its error codes. */
export type InvoiceProblem =
  /** a negative price, quantity, discount or amount received (VALIDATION_ERROR) */
  | "NEGATIVE"
  /** discount above the total, or a percent above 100 */
  | "INVALID_DISCOUNT"
  /** more received than the net total (only when change is not given) */
  | "INVALID_PAYMENT";

export interface InvoiceTotals {
  lineTotals: number[];
  total: number;
  discountAmount: number;
  netTotal: number;
  /** What is posted as `receiveAmount`. */
  received: number;
  totalDue: number;
  /** Cash handed back: only when `giveChange` and more was tendered than the net total. */
  change: number;
  problems: InvoiceProblem[];
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

/**
 * @param tendered what the customer handed over (POS) or the amount received (invoice form)
 * @param giveChange true at the POS: anything over the net total is change, and only the
 *   net total is posted as received. False on the invoice form, where it is an error.
 */
export function invoiceTotals(
  lines: readonly TotalsLine[],
  discount: number,
  discountType: DiscountType,
  tendered: number,
  giveChange = false,
): InvoiceTotals {
  const problems = new Set<InvoiceProblem>();
  const lineTotals = lines.map((line) => {
    if (line.salesPrice < 0 || line.quantity < 0) problems.add("NEGATIVE");
    return round2(round3(line.quantity) * line.salesPrice);
  });
  const total = round2(lineTotals.reduce((sum, value) => sum + value, 0));

  if (discount < 0 || tendered < 0) problems.add("NEGATIVE");
  const discountAmount = discountType === "Percent" ? round2((total * discount) / 100) : round2(discount);
  if ((discountType === "Percent" && discount > 100) || discountAmount > total) problems.add("INVALID_DISCOUNT");
  const netTotal = round2(total - discountAmount);

  const payable = Math.max(0, netTotal);
  let received = round2(Math.max(0, tendered));
  let change = 0;
  if (received > payable) {
    if (giveChange) {
      change = round2(received - payable);
      received = payable;
    } else {
      problems.add("INVALID_PAYMENT");
    }
  }
  return {
    lineTotals,
    total,
    discountAmount,
    netTotal,
    received,
    totalDue: round2(netTotal - received),
    change,
    problems: [...problems],
  };
}

/**
 * `SalesEntry` needs a customer (API docs; a `null` `customerId` is refused with 400
 * `VALIDATION_ERROR`, verified on the dev API 2026-12-01). Counter sales use a registered
 * customer such as "Walk-in" (backend hand-over B12).
 */
export const CUSTOMER_REQUIRED = {
  title: "Choose a customer",
  message: 'Every sale needs a customer. For counter sales, register one customer such as "Walk-in" and pick it.',
} as const;

/** A sentence for the first problem, in the words a cashier needs. */
export function describeInvoiceProblem(problem: InvoiceProblem): string {
  switch (problem) {
    case "NEGATIVE":
      return "Prices, quantities, the discount and the amount received cannot be negative.";
    case "INVALID_DISCOUNT":
      return "The discount is more than the invoice total (or above 100%).";
    case "INVALID_PAYMENT":
      return "The amount received is more than the net total.";
  }
}
