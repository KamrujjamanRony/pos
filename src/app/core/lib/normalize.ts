/**
 * Response adapters. The live API names many figures differently from the
 * Postman collection the screens were built against (`netTotal` for
 * `netAmount`, `closingBalance` for `balance`, `balanceQuantity` for
 * `balance`…). Each adapter keeps whatever the server sent and fills in the
 * model's field from the server's spelling, so a screen reads one shape.
 *
 * Field names were confirmed against https://apibiopro.amanstall.com/p on
 * 2026-10-14 with test documents covering every module.
 */
import type {
  CashBookRow,
  CashLedgerRow,
  DailySalesRow,
  DepositWithdraw,
  ExpenseName,
  GrossProfitRow,
  OutstandingInvoice,
  PartyBalanceRow,
  PartyLedger,
  PartyLedgerRow,
  PurchaseEntry,
  PurchaseReturn,
  SalesEntry,
  SalesReturn,
  StaffSalesRow,
  StockLedgerRow,
  StockRow,
  TopItemRow,
} from "./models";

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose => !!value && typeof value === "object" && !Array.isArray(value);

/** The first defined value among `keys` — the model's name first, then the API's. */
const first = (row: Loose, ...keys: string[]): unknown => {
  for (const key of keys) if (row[key] !== undefined && row[key] !== null) return row[key];
  return undefined;
};
const num = (row: Loose, ...keys: string[]): number => {
  const value = Number(first(row, ...keys));
  return Number.isFinite(value) ? value : 0;
};
const str = (row: Loose, ...keys: string[]): string => {
  const value = first(row, ...keys);
  return value === undefined ? "" : String(value);
};

/** Lists arrive bare, or wrapped as `{ rows }` / `{ items }`. */
export const listOf = (body: unknown): Loose[] => {
  if (Array.isArray(body)) return body.filter(isObject);
  if (isObject(body)) {
    const nested = first(body, "rows", "items", "data");
    if (Array.isArray(nested)) return nested.filter(isObject);
  }
  return [];
};

/** Applies an adapter to a list response. */
export const mapList =
  <T>(adapt: (row: Loose) => T) =>
  (body: unknown): T[] =>
    listOf(body).map(adapt);

/* ------------------------------------------------------------------ *
 * Documents
 * ------------------------------------------------------------------ */

/** Sales invoices, sales returns, purchases and purchase returns share these totals. */
function documentTotals(row: Loose) {
  return {
    grossAmount: num(row, "grossAmount", "total"),
    netAmount: num(row, "netAmount", "netTotal"),
    dueAmount: num(row, "dueAmount", "totalDue"),
  };
}

export const toSalesEntry = (row: Loose): SalesEntry =>
  ({
    ...row,
    ...documentTotals(row),
    referredName: str(row, "referredName", "byReferredName") || undefined,
    employeeName: str(row, "employeeName", "byEmployeeName") || undefined,
    // The API says "Tk" for a flat discount.
    discountType: row.discountType === "Percent" ? "Percent" : "Tk",
  }) as unknown as SalesEntry;

export const toSalesReturn = (row: Loose): SalesReturn => ({ ...row, ...documentTotals(row) }) as unknown as SalesReturn;
export const toPurchaseEntry = (row: Loose): PurchaseEntry => ({ ...row, ...documentTotals(row) }) as unknown as PurchaseEntry;
export const toPurchaseReturn = (row: Loose): PurchaseReturn => ({ ...row, ...documentTotals(row) }) as unknown as PurchaseReturn;

/** Create/update/get answer a single document; lists answer many. */
export const one =
  <T>(adapt: (row: Loose) => T) =>
  (body: unknown): T =>
    adapt(isObject(body) ? body : {});

/* ------------------------------------------------------------------ *
 * Stock
 * ------------------------------------------------------------------ */

/**
 * `Stock/Search` reports opening, received, issued and balance per item. It has
 * no rate, so value and reorder level are filled in from the item master by
 * `withItemCosts`.
 */
export const toStockRow = (row: Loose): StockRow => ({
  itemId: num(row, "itemId"),
  itemCode: str(row, "itemCode"),
  itemName: str(row, "itemName"),
  branchId: num(row, "branchId"),
  branchName: str(row, "branchName") || "All branches",
  categoryName: str(row, "categoryName"),
  opening: num(row, "opening", "openingQuantity"),
  purchase: num(row, "purchase", "receiveQuantity"),
  purchaseReturn: num(row, "purchaseReturn"),
  sales: num(row, "sales", "issueQuantity"),
  salesReturn: num(row, "salesReturn"),
  transferIn: num(row, "transferIn"),
  transferOut: num(row, "transferOut"),
  balance: num(row, "balance", "balanceQuantity"),
  rate: num(row, "rate"),
  value: num(row, "value", "amount"),
  reorderQuantity: num(row, "reorderQuantity"),
});

/** Prices stock at the item's purchase price and adds its reorder level, where the report lacks them. */
export function withItemCosts(
  rows: readonly StockRow[],
  items: readonly { id: number; purchasePrice: number; reorderQuantity: number }[],
): StockRow[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return rows.map((row) => {
    const item = byId.get(row.itemId);
    if (!item) return row;
    const rate = row.rate || item.purchasePrice || 0;
    return {
      ...row,
      rate,
      value: row.value || Math.round(row.balance * rate * 100) / 100,
      reorderQuantity: row.reorderQuantity || item.reorderQuantity || 0,
    };
  });
}

const SOURCE_LABELS: Record<string, string> = {
  Purchase: "Purchase",
  PurchaseReturn: "Purchase return",
  Sales: "Sale",
  Sale: "Sale",
  SalesReturn: "Sales return",
  Opening: "Opening",
  ItemOpening: "Opening",
};

/** `Stock/Ledger` rows are Receive/Issue movements; the running balance is built here, per item and branch. */
export function toStockLedger(body: unknown): StockLedgerRow[] {
  const running = new Map<string, number>();
  return listOf(body).map((row) => {
    const source = str(row, "documentType", "source");
    const kind = str(row, "transactionType").toLowerCase();
    const quantity = num(row, "quantity");
    const inQty = "inQty" in row ? num(row, "inQty") : kind === "receive" || kind === "in" ? quantity : 0;
    const outQty = "outQty" in row ? num(row, "outQty") : kind === "issue" || kind === "out" ? quantity : 0;
    const key = `${num(row, "itemId")}-${num(row, "branchId")}`;
    const balance = "balance" in row ? num(row, "balance") : (running.get(key) ?? 0) + inQty - outQty;
    running.set(key, balance);
    const documentType =
      source === "Transfer" ? (inQty ? "Transfer in" : "Transfer out") : (SOURCE_LABELS[source] ?? source);
    return {
      date: str(row, "date", "transactionDate"),
      documentNo: str(row, "documentNo", "sourceNo"),
      documentType,
      itemId: num(row, "itemId"),
      itemName: str(row, "itemName"),
      branchName: str(row, "branchName"),
      inQty,
      outQty,
      balance,
      remarks: str(row, "remarks"),
    };
  });
}

/* ------------------------------------------------------------------ *
 * Cash book
 * ------------------------------------------------------------------ */

export const toCashBookRow = (row: Loose): CashBookRow => ({
  mode: str(row, "mode") === "Bank" ? "Bank" : "Cash",
  accountId: num(row, "accountId"),
  accountName: str(row, "accountName"),
  opening: num(row, "opening", "openingBalance"),
  inflow: num(row, "inflow", "inAmount"),
  outflow: num(row, "outflow", "outAmount"),
  balance: num(row, "balance", "balanceAmount"),
});

const LEDGER_SOURCES: Record<string, string> = {
  Sales: "Sales invoice",
  SalesReturn: "Sales return",
  Purchase: "Purchase",
  PurchaseReturn: "Purchase return",
  Receipt: "Money receipt",
  Payment: "Payment",
  FundTransfer: "Fund transfer",
  Loan: "Loan",
  DepositWithdraw: "Deposit / withdrawal",
  Deposit: "Deposit",
  Withdrawal: "Withdrawal",
};

/** `CashBook/Ledger` has no particulars or running balance; both are composed here, per account. */
export function toCashLedger(body: unknown): CashLedgerRow[] {
  const running = new Map<string, number>();
  return listOf(body).map((row) => {
    const type = str(row, "transactionType") === "Out" ? "Out" : "In";
    const amount = num(row, "amount");
    const mode = str(row, "mode") === "Bank" ? "Bank" : "Cash";
    const key = `${mode}-${num(row, "accountId")}`;
    const balance = "balance" in row ? num(row, "balance") : (running.get(key) ?? 0) + (type === "In" ? amount : -amount);
    running.set(key, balance);
    const source = str(row, "source");
    const party = str(row, "customerName", "supplierName");
    const particulars =
      str(row, "particulars") || [LEDGER_SOURCES[source] ?? source, party, str(row, "remarks")].filter(Boolean).join(" · ");
    return {
      date: str(row, "date", "transactionDate"),
      documentNo: str(row, "documentNo", "sourceNo"),
      particulars,
      mode,
      accountName: str(row, "accountName"),
      transactionType: type,
      amount,
      balance,
    };
  });
}

/**
 * `DepositWithdraw` rows. The table keeps `cashInHandId` / `cashAtBankId`; the
 * DTO answers `mode` + `accountId` like the loan vouchers. Either is accepted.
 */
export const toDepositWithdraw = (row: Loose): DepositWithdraw => {
  const declared = str(row, "mode", "paymentMode");
  const mode = declared ? (declared === "Bank" ? "Bank" : "Cash") : num(row, "cashAtBankId") ? "Bank" : "Cash";
  const type = str(row, "voucherType", "type");
  return {
    ...row,
    voucherNo: str(row, "voucherNo", "depositNo", "withdrawalNo"),
    voucherDate: str(row, "voucherDate", "date"),
    voucherType: row.isWithdrawal === true || /^withdraw/i.test(type) ? "Withdrawal" : "Deposit",
    mode,
    accountId: num(row, "accountId", mode === "Bank" ? "cashAtBankId" : "cashInHandId") || null,
    amount: num(row, "amount"),
    particulars: str(row, "particulars"),
    referenceNo: str(row, "referenceNo"),
    remarks: str(row, "remarks"),
    accountName: str(row, "accountName", mode === "Bank" ? "cashAtBankName" : "cashInHandName") || undefined,
  } as unknown as DepositWithdraw;
};

/* ------------------------------------------------------------------ *
 * Expenses
 * ------------------------------------------------------------------ */

export const toExpenseName = (row: Loose): ExpenseName =>
  ({
    ...row,
    expenseHeadId: num(row, "expenseHeadId") || null,
    name: str(row, "name", "expenseName"),
    remarks: str(row, "remarks"),
    expenseHeadName: str(row, "expenseHeadName", "headName") || undefined,
  }) as unknown as ExpenseName;

/* ------------------------------------------------------------------ *
 * Parties
 * ------------------------------------------------------------------ */

export const toPartyBalance = (row: Loose): PartyBalanceRow => ({
  partyId: num(row, "partyId"),
  partyName: str(row, "partyName"),
  contact: str(row, "contact", "partyContactNumber"),
  opening: num(row, "opening", "openingBalance"),
  debit: num(row, "debit", "totalDebit"),
  credit: num(row, "credit", "totalCredit"),
  balance: num(row, "balance", "closingBalance"),
});

const toPartyLedgerRow = (row: Loose): PartyLedgerRow => ({
  date: str(row, "date"),
  documentNo: str(row, "documentNo", "sourceNo"),
  particulars: str(row, "particulars", "source"),
  debit: num(row, "debit"),
  credit: num(row, "credit"),
  balance: num(row, "balance"),
});

/** `PartyLedger/*Ledger` answers a statement head with its rows. */
export function toPartyLedger(body: unknown): PartyLedger {
  const head = isObject(body) ? body : {};
  const rows = listOf(Array.isArray(body) ? body : head.rows).map(toPartyLedgerRow);
  return {
    partyId: num(head, "partyId"),
    partyName: str(head, "partyName"),
    opening: num(head, "openingBalance", "opening"),
    debit: num(head, "totalDebit", "debit"),
    credit: num(head, "totalCredit", "credit"),
    closing: "closingBalance" in head ? num(head, "closingBalance") : (rows.at(-1)?.balance ?? 0),
    rows,
  };
}

export const toOutstanding = (row: Loose): OutstandingInvoice => ({
  documentId: num(row, "documentId", "id"),
  documentNo: str(row, "documentNo", "invoiceNo"),
  documentDate: str(row, "documentDate", "invoiceDate"),
  netAmount: num(row, "netAmount", "netTotal"),
  paidAmount: "paidAmount" in row ? num(row, "paidAmount") : num(row, "paidAtEntry") + num(row, "settledByVouchers"),
  dueAmount: num(row, "dueAmount", "outstandingAmount"),
});

/* ------------------------------------------------------------------ *
 * Reports
 * ------------------------------------------------------------------ */

export const toDailySales = (row: Loose): DailySalesRow => ({
  date: str(row, "date"),
  invoiceCount: num(row, "invoiceCount"),
  grossAmount: num(row, "grossAmount", "grossTotal"),
  discount: num(row, "discount", "discountAmount"),
  netAmount: num(row, "netAmount", "netTotal"),
  received: num(row, "received", "receiveAmount"),
  due: num(row, "due", "totalDue"),
  returnAmount: num(row, "returnAmount"),
  netSales: num(row, "netSales", "netTotal"),
});

/** `Report/GrossProfit` is per item, not per day. */
export const toGrossProfit = (row: Loose): GrossProfitRow => {
  const salesAmount = num(row, "salesAmount", "revenue");
  const profit = num(row, "profit", "grossProfit");
  return {
    itemId: num(row, "itemId"),
    itemCode: str(row, "itemCode"),
    itemName: str(row, "itemName"),
    categoryName: str(row, "categoryName"),
    quantity: num(row, "quantity", "quantitySold"),
    salesAmount,
    costAmount: num(row, "costAmount", "costOfSales"),
    profit,
    marginPercent: "marginPercent" in row ? num(row, "marginPercent") : salesAmount ? (profit / salesAmount) * 100 : 0,
  };
};

export const toTopItem = (row: Loose): TopItemRow => ({
  itemId: num(row, "itemId"),
  itemName: str(row, "itemName"),
  itemCode: str(row, "itemCode"),
  quantity: num(row, "quantity", "quantitySold"),
  amount: num(row, "amount", "revenue"),
});

export const toStaffSales = (row: Loose): StaffSalesRow => ({
  id: num(row, "id", "partyId"),
  name: str(row, "name", "partyName"),
  invoiceCount: num(row, "invoiceCount"),
  amount: num(row, "amount", "netTotal"),
});
