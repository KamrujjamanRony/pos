import type { IconName } from "@/ui/icon";
import type { Tone } from "@/ui/primitives";
import type { DepositWithdrawType, ExpenseName, Id, NamedEntity } from "./models";

export interface DepositTypeMeta {
  value: DepositWithdrawType;
  label: string;
  /** Which way the cash book moves. */
  direction: "In" | "Out";
  hint: string;
  tone: Tone;
  icon: IconName;
}

/** A deposit brings money into an account; a withdrawal pays it out. */
export const DEPOSIT_TYPES: readonly DepositTypeMeta[] = [
  { value: "Deposit", label: "Deposit", direction: "In", hint: "Capital or other money brought in", tone: "pos", icon: "arrowDownRight" },
  { value: "Withdrawal", label: "Withdrawal", direction: "Out", hint: "Expenses and drawings paid out", tone: "neg", icon: "arrowUpRight" },
];

export const depositType = (value: DepositWithdrawType | string | null | undefined): DepositTypeMeta =>
  DEPOSIT_TYPES.find((type) => type.value === value) ?? DEPOSIT_TYPES[0];

/** Where a withdrawal lands when its particulars name no registered expense. */
export const UNCLASSIFIED = "Unclassified";

export interface ExpenseMatch {
  expenseHeadId: Id | null;
  headName: string;
  /** The registered expense, when one matched. */
  expense: ExpenseName | null;
}

/** Case- and spacing-insensitive form of a name, for matching typed text. */
export const textKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * A withdrawal carries no expense id — the API only stores its particulars —
 * so the expense is recovered from the text. Particulars that are an expense
 * name, or start with one ("Electricity Bill - September"), count as that
 * expense; the longest name wins, so "Office rent advance" beats "Office rent".
 */
export function expenseClassifier(names: readonly ExpenseName[], heads: readonly NamedEntity[]) {
  const candidates = names
    .map((expense) => ({ expense, key: textKey(expense.name) }))
    .filter((candidate) => candidate.key)
    .sort((a, b) => b.key.length - a.key.length);
  const headName = (expense: ExpenseName) =>
    expense.expenseHeadName || heads.find((head) => head.id === expense.expenseHeadId)?.name || UNCLASSIFIED;

  return (particulars: string | null | undefined): ExpenseMatch => {
    const text = textKey(particulars ?? "");
    const hit = text
      ? candidates.find(({ key }) => text === key || (text.startsWith(key) && /[^a-z0-9]/.test(text.charAt(key.length))))
      : undefined;
    if (!hit) return { expenseHeadId: null, headName: UNCLASSIFIED, expense: null };
    return { expenseHeadId: hit.expense.expenseHeadId, headName: headName(hit.expense), expense: hit.expense };
  };
}
