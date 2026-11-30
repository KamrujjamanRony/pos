import { api, ApiError } from "./api";
import type { MenuName } from "./permissions";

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
  /** The menu whose `edit` permission the API checks on `PUT`. */
  menu: MenuName;
  /** A dedicated edit page (`?id=`), for documents edited outside their list. */
  editPath?: string;
}

const KINDS: readonly DocumentKind[] = [
  { prefix: "BLI", label: "Sales invoice", resource: "SalesEntry", segment: "ByInvoiceNo", path: "/sales/invoices", menu: "Sales Entry", editPath: "/sales/invoices/edit" },
  { prefix: "SR", label: "Sales return", resource: "SalesReturn", segment: "ByReturnNo", path: "/sales/returns", menu: "Sales Return" },
  { prefix: "PI", label: "Purchase entry", resource: "PurchaseEntry", segment: "ByInvoiceNo", path: "/purchase/entries", menu: "Purchase Entry", editPath: "/purchase/entries/edit" },
  { prefix: "PR", label: "Purchase return", resource: "PurchaseReturn", segment: "ByReturnNo", path: "/purchase/returns", menu: "Purchase Return" },
  { prefix: "ST", label: "Stock transfer", resource: "StockTransfer", segment: "ByTransferNo", path: "/inventory/transfers", menu: "Stock Transfer" },
  { prefix: "FT", label: "Fund transfer", resource: "FundTransfer", segment: "ByTransferNo", path: "/cash/transfers", menu: "Fund Transfer" },
  { prefix: "DP", label: "Deposit", resource: "DepositWithdraw", segment: "ByVoucherNo", path: "/cash/deposits", menu: "Deposit Withdraw" },
  { prefix: "WD", label: "Withdrawal", resource: "DepositWithdraw", segment: "ByVoucherNo", path: "/cash/deposits", menu: "Deposit Withdraw" },
  { prefix: "LN", label: "Loan voucher", resource: "Loan", segment: "ByVoucherNo", path: "/loans/vouchers", menu: "Loan" },
  { prefix: "RC", label: "Receipt", resource: "Receipt", segment: "ByReceiptNo", path: "/finance/receipts", menu: "Receipt" },
  { prefix: "PY", label: "Supplier payment", resource: "Payment", segment: "ByPaymentNo", path: "/finance/payments", menu: "Payment" },
];

/** Every supported kind, for help text. */
export const DOCUMENT_KINDS = KINDS;

/** Prefix + yyMM + serial (4 digits, more once a month passes 9999). */
const PATTERN = /^(BLI|SR|PI|PR|ST|FT|DP|WD|LN|RC|PY)\d{8,}$/i;
const DATE_FIELDS = ["invoiceDate", "returnDate", "transferDate", "voucherDate", "receiptDate", "paymentDate", "date"];
const NUMBER_FIELDS = ["invoiceNo", "returnNo", "transferNo", "voucherNo", "receiptNo", "paymentNo"];

/** The kind of document a typed number belongs to, or null when it is not a document number. */
export function documentKind(text: string): DocumentKind | null {
  const match = PATTERN.exec(text.trim());
  if (!match) return null;
  const prefix = match[1].toUpperCase();
  return KINDS.find((kind) => kind.prefix === prefix) ?? null;
}

export interface DocumentSummary {
  kind: DocumentKind;
  id: number | string;
  number: string;
  date: string;
  /** Who or what is on the other side: a customer, supplier, branch pair or accounts. */
  party: string;
  /** Extra one-liners: type, branch, payment account. */
  facts: string[];
  /** Money figures the API returned, in reading order. */
  figures: { label: string; value: number }[];
  lines: { label: string; quantity: number | null; rate: number | null; amount: number | null }[];
  remarks: string;
}

type Loose = Record<string, unknown>;
const text = (row: Loose, key: string) => (typeof row[key] === "string" ? (row[key] as string).trim() : "");
const amount = (row: Loose, ...keys: string[]) => {
  for (const key of keys) if (typeof row[key] === "number") return row[key] as number;
  return null;
};

/** The money figures each kind returns, in the order a reader expects them. */
const FIGURES: [label: string, key: string][] = [
  ["Total", "total"],
  ["Discount", "discountAmount"],
  ["Net total", "netTotal"],
  ["Received", "receiveAmount"],
  ["Paid", "cashPayment"],
  ["Refunded", "refundAmount"],
  ["Cash back", "cashReceive"],
  ["Due at entry", "totalDue"],
  ["Amount", "amount"],
  ["Allocated", "allocatedAmount"],
  ["On account", "onAccountAmount"],
];

/** A display summary of any document, from the fields its `By…No` route returns. */
export function summarizeDocument(kind: DocumentKind, row: Loose): DocumentSummary {
  const pair = (from: string, to: string) => (text(row, from) || text(row, to) ? `${text(row, from) || "—"} → ${text(row, to) || "—"}` : "");
  const party =
    text(row, "customerName") ||
    text(row, "supplierName") ||
    text(row, "loanPartyName") ||
    text(row, "partyName") ||
    pair("fromBranchName", "toBranchName") ||
    pair("fromAccountName", "toAccountName") ||
    text(row, "particulars") ||
    text(row, "accountName");
  const account = text(row, "paymentAccountName") || text(row, "accountName");
  const mode = text(row, "paymentMode") || text(row, "mode");
  const facts = [
    text(row, "voucherType") || text(row, "loanType"),
    text(row, "branchName"),
    mode || account ? [mode, account].filter(Boolean).join(" · ") : "",
    text(row, "referenceNo") ? `Ref. ${text(row, "referenceNo")}` : "",
  ].filter(Boolean);
  const figures = FIGURES.flatMap(([label, key]) => {
    const value = amount(row, key);
    return value === null ? [] : [{ label, value }];
  });
  const details = Array.isArray(row["details"]) ? (row["details"] as Loose[]) : [];
  const lines = details.map((line) => ({
    label:
      [text(line, "itemName"), text(line, "serialNo") ? `SN ${text(line, "serialNo")}` : ""].filter(Boolean).join(" · ") ||
      text(line, "invoiceNo") ||
      "—",
    quantity: amount(line, "quantity"),
    rate: amount(line, "salesPrice", "purchasePrice"),
    amount: amount(line, "total", "amount"),
  }));
  const number = NUMBER_FIELDS.map((key) => text(row, key)).find(Boolean) ?? "";
  const date = DATE_FIELDS.map((key) => text(row, key)).find(Boolean) ?? "";
  return {
    kind,
    id: (row["id"] as number | string) ?? "",
    number,
    date: date.slice(0, 10),
    party,
    facts,
    figures,
    lines,
    remarks: text(row, "remarks"),
  };
}

/** Why a lookup failed: the number is unknown, or the API could not answer. */
export class DocumentLookupError extends Error {
  constructor(
    message: string,
    readonly notFound: boolean,
  ) {
    super(message);
  }
}

/**
 * Fetches a document by its number. Rejects with `DocumentLookupError`:
 * `notFound` when the API has no such document, otherwise with the API's reason.
 */
export async function findDocument(input: string): Promise<DocumentSummary> {
  const kind = documentKind(input);
  if (!kind) throw new DocumentLookupError("Not a document number.", true);
  const number = input.trim().toUpperCase();
  let raw: unknown;
  try {
    raw = await api.get<unknown>(`${kind.resource}/${kind.segment}/${encodeURIComponent(number)}`, undefined, true);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !error.missingEndpoint) {
      throw new DocumentLookupError(`No ${kind.label.toLowerCase()} has this number.`, true);
    }
    const reason = error instanceof Error && error.message ? error.message : "The server did not answer.";
    throw new DocumentLookupError(`Could not look it up: ${reason}`, false);
  }
  const row = (Array.isArray(raw) ? raw[0] : raw) as Loose | null | undefined;
  if (!row || typeof row !== "object") throw new DocumentLookupError(`No ${kind.label.toLowerCase()} has this number.`, true);
  const summary = summarizeDocument(kind, row);
  return { ...summary, number: summary.number || number };
}

export interface DocumentLink {
  path: string;
  queryParams: Record<string, string>;
}

/**
 * Where to go for a found document: its list searched for its number, with the
 * date range opened back to its date, and an optional action for the list to run.
 */
export function documentLink(doc: DocumentSummary, open?: "view" | "edit" | "print"): DocumentLink {
  if (open === "edit" && doc.kind.editPath) return { path: doc.kind.editPath, queryParams: { id: String(doc.id) } };
  return {
    path: doc.kind.path,
    queryParams: { q: doc.number, ...(doc.date ? { from: doc.date } : {}), ...(open ? { open } : {}) },
  };
}
