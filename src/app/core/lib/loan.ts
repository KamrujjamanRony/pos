import type { Tone } from "@/ui/primitives";
import type { IconName } from "@/ui/icon";
import type { Id, LoanBalanceRow, LoanLedger, LoanLedgerRow, LoanType } from "./models";
import { round2 } from "./format";

export interface LoanTypeMeta {
  value: LoanType;
  label: string;
  /** Which way the cash book moves. */
  direction: "In" | "Out";
  /** Which balance the voucher changes, and how. */
  effect: string;
  tone: Tone;
  icon: IconName;
}

/**
 * The four vouchers. Taken and Collect bring money in; Repay and Given send it
 * out. Taken/Repay move what we owe a party, Given/Collect what they owe us.
 */
export const LOAN_TYPES: readonly LoanTypeMeta[] = [
  { value: "Taken", label: "Loan taken", direction: "In", effect: "We owe the party more", tone: "info", icon: "arrowDownRight" },
  { value: "Repay", label: "Repayment", direction: "Out", effect: "We owe the party less", tone: "warn", icon: "arrowUpRight" },
  { value: "Given", label: "Loan given", direction: "Out", effect: "The party owes us more", tone: "brand", icon: "arrowUpRight" },
  { value: "Collect", label: "Collection", direction: "In", effect: "The party owes us less", tone: "pos", icon: "arrowDownRight" },
];

export const loanType = (value: LoanType | string | null | undefined): LoanTypeMeta =>
  LOAN_TYPES.find((type) => type.value === value) ?? LOAN_TYPES[0];

/* ------------------------------------------------------------------ *
 * The Balance and Ledger reports are read defensively: the field names
 * below cover the spellings the API is likely to use, and anything that
 * is missing is derived from the four running totals.
 * ------------------------------------------------------------------ */

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose => !!value && typeof value === "object" && !Array.isArray(value);

/** The first of `keys` present on `row`, case-insensitively. */
function pick(row: Loose, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in row && row[key] !== undefined && row[key] !== null) return row[key];
  }
  const lower = new Map(Object.keys(row).map((key) => [key.toLowerCase(), key]));
  for (const key of keys) {
    const actual = lower.get(key.toLowerCase());
    if (actual && row[actual] !== undefined && row[actual] !== null) return row[actual];
  }
  return undefined;
}

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const text = (value: unknown): string => (value === undefined || value === null ? "" : String(value));

/** Accepts a bare array or the usual wrappers around one. */
function rowsOf(body: unknown, ...keys: string[]): Loose[] {
  if (Array.isArray(body)) return body.filter(isObject);
  if (isObject(body)) {
    const nested = pick(body, ...keys, "rows", "items", "data", "list");
    if (Array.isArray(nested)) return nested.filter(isObject);
  }
  return [];
}

export function toLoanBalanceRows(body: unknown): LoanBalanceRow[] {
  return rowsOf(body, "parties", "balances").map((row) => {
    const taken = num(pick(row, "taken", "totalTaken", "takenAmount", "loanTaken"));
    const repaid = num(pick(row, "repaid", "totalRepaid", "repay", "totalRepay", "repaidAmount", "repayAmount"));
    const given = num(pick(row, "given", "totalGiven", "givenAmount", "loanGiven"));
    const collected = num(pick(row, "collected", "totalCollected", "collect", "totalCollect", "collectedAmount", "collectAmount"));
    const payable = pick(row, "payable", "weOwe", "owedToParty", "payableBalance", "takenBalance", "takenOutstanding", "toPay");
    const receivable = pick(row, "receivable", "theyOwe", "owedByParty", "receivableBalance", "givenBalance", "givenOutstanding", "toReceive");
    return {
      loanPartyId: num(pick(row, "loanPartyId", "partyId", "id")),
      loanPartyName: text(pick(row, "loanPartyName", "partyName", "name")),
      contactNumber: text(pick(row, "contactNumber", "contact", "mobileNumber")),
      taken,
      repaid,
      given,
      collected,
      payable: payable === undefined ? round2(taken - repaid) : num(payable),
      receivable: receivable === undefined ? round2(given - collected) : num(receivable),
    };
  });
}

function signedDelta(type: LoanType, amount: number) {
  switch (type) {
    case "Taken":
      return { payable: amount, receivable: 0 };
    case "Repay":
      return { payable: -amount, receivable: 0 };
    case "Given":
      return { payable: 0, receivable: amount };
    case "Collect":
      return { payable: 0, receivable: -amount };
  }
}

export function toLoanLedger(body: unknown, fallback: { loanPartyId: Id; loanPartyName: string }): LoanLedger {
  const head: Loose = isObject(body) ? body : {};
  const raw = rowsOf(body, "entries", "transactions", "details", "vouchers", "ledger");

  const openingPayable = num(pick(head, "openingPayable", "openingWeOwe", "openingTakenBalance", "openingPayableBalance"));
  const openingReceivable = num(pick(head, "openingReceivable", "openingTheyOwe", "openingGivenBalance", "openingReceivableBalance"));

  let payable = openingPayable;
  let receivable = openingReceivable;
  const rows: LoanLedgerRow[] = raw.map((row) => {
    const type = loanType(text(pick(row, "loanType", "type", "voucherType"))).value;
    const amount = num(pick(row, "amount", "taken", "repaid", "given", "collected"));
    const delta = signedDelta(type, amount);
    payable = round2(payable + delta.payable);
    receivable = round2(receivable + delta.receivable);
    const runningPayable = pick(row, "payableBalance", "runningPayable", "payable", "weOwe", "balancePayable");
    const runningReceivable = pick(row, "receivableBalance", "runningReceivable", "receivable", "theyOwe", "balanceReceivable");
    // Trust the server's running figures when it sends them, and carry on from them.
    if (runningPayable !== undefined) payable = num(runningPayable);
    if (runningReceivable !== undefined) receivable = num(runningReceivable);
    return {
      date: text(pick(row, "voucherDate", "date", "transactionDate")),
      voucherNo: text(pick(row, "voucherNo", "documentNo", "loanNo")),
      loanType: type,
      mode: text(pick(row, "mode", "paymentMode")),
      accountName: text(pick(row, "accountName", "account")),
      referenceNo: text(pick(row, "referenceNo", "reference")),
      remarks: text(pick(row, "remarks", "particulars", "narration")),
      amount,
      payableBalance: payable,
      receivableBalance: receivable,
    };
  });

  const closingPayable = pick(head, "closingPayable", "closingWeOwe", "closingTakenBalance", "closingPayableBalance");
  const closingReceivable = pick(head, "closingReceivable", "closingTheyOwe", "closingGivenBalance", "closingReceivableBalance");

  return {
    loanPartyId: num(pick(head, "loanPartyId", "partyId")) || fallback.loanPartyId,
    loanPartyName: text(pick(head, "loanPartyName", "partyName", "name")) || fallback.loanPartyName,
    openingPayable,
    openingReceivable,
    rows,
    closingPayable: closingPayable === undefined ? payable : num(closingPayable),
    closingReceivable: closingReceivable === undefined ? receivable : num(closingReceivable),
  };
}
