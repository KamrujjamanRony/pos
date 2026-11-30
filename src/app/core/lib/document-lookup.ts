import { api } from "./api";

/**
 * Finding a saved document by the number printed on it. The API stamps every
 * document with a prefix + yyMM + serial (`BLI26110001`) and answers
 * `GET /{Resource}/By…No/{no}` for each kind ("Recall / Reprint" in the docs).
 */
export interface DocumentKind {
  prefix: string;
  label: string;
  resource: string;
  segment: string;
  /** The list screen that shows this kind of document. */
  path: string;
}

const KINDS: readonly DocumentKind[] = [
  { prefix: "BLI", label: "Sales invoice", resource: "SalesEntry", segment: "ByInvoiceNo", path: "/sales/invoices" },
  { prefix: "SR", label: "Sales return", resource: "SalesReturn", segment: "ByReturnNo", path: "/sales/returns" },
  { prefix: "PI", label: "Purchase entry", resource: "PurchaseEntry", segment: "ByInvoiceNo", path: "/purchase/entries" },
  { prefix: "PR", label: "Purchase return", resource: "PurchaseReturn", segment: "ByReturnNo", path: "/purchase/returns" },
  { prefix: "ST", label: "Stock transfer", resource: "StockTransfer", segment: "ByTransferNo", path: "/inventory/transfers" },
  { prefix: "FT", label: "Fund transfer", resource: "FundTransfer", segment: "ByTransferNo", path: "/cash/transfers" },
  { prefix: "DP", label: "Deposit", resource: "DepositWithdraw", segment: "ByVoucherNo", path: "/cash/deposits" },
  { prefix: "WD", label: "Withdrawal", resource: "DepositWithdraw", segment: "ByVoucherNo", path: "/cash/deposits" },
  { prefix: "LN", label: "Loan voucher", resource: "Loan", segment: "ByVoucherNo", path: "/loans/vouchers" },
  { prefix: "RC", label: "Receipt", resource: "Receipt", segment: "ByReceiptNo", path: "/finance/receipts" },
  { prefix: "PY", label: "Supplier payment", resource: "Payment", segment: "ByPaymentNo", path: "/finance/payments" },
];

const PATTERN = /^(BLI|SR|PI|PR|ST|FT|DP|WD|LN|RC|PY)\d{4,}$/i;
const DATE_FIELDS = ["invoiceDate", "returnDate", "transferDate", "voucherDate", "receiptDate", "paymentDate", "date"];

/** The kind of document a typed number belongs to, or null when it is not a document number. */
export function documentKind(text: string): DocumentKind | null {
  const match = PATTERN.exec(text.trim());
  if (!match) return null;
  const prefix = match[1].toUpperCase();
  return KINDS.find((kind) => kind.prefix === prefix) ?? null;
}

export interface DocumentLink {
  path: string;
  queryParams: { q: string; from?: string };
}

/**
 * Checks the document exists and returns where it is listed: its screen,
 * searched for its number, with the date range opened back to its date.
 * Rejects when the API has no document with that number.
 */
export async function locateDocument(text: string): Promise<DocumentLink> {
  const kind = documentKind(text);
  if (!kind) throw new Error("Not a document number");
  const number = text.trim().toUpperCase();
  const raw = await api.get<unknown>(`${kind.resource}/${kind.segment}/${encodeURIComponent(number)}`, undefined, true);
  const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!row) throw new Error("Not found");
  const date = DATE_FIELDS.map((key) => row[key]).find((value): value is string => typeof value === "string");
  return { path: kind.path, queryParams: { q: number, ...(date ? { from: date.slice(0, 10) } : {}) } };
}
