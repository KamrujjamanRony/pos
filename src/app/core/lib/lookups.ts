import type { Signal } from "@angular/core";
import type { CashAccount, Customer, Employee, ExpenseName, Id, Item, LoanParty, NamedEntity, Supplier } from "./models";
import { posApi } from "./pos-api";
import { createStore, watch } from "./store";

export interface LookupState {
  branches: NamedEntity[];
  couriers: NamedEntity[];
  departments: NamedEntity[];
  categories: NamedEntity[];
  units: NamedEntity[];
  origins: NamedEntity[];
  brands: NamedEntity[];
  areas: NamedEntity[];
  referrals: NamedEntity[];
  items: Item[];
  customers: Customer[];
  suppliers: Supplier[];
  employees: Employee[];
  cashAccounts: CashAccount[];
  bankAccounts: CashAccount[];
  loanParties: LoanParty[];
  expenseHeads: NamedEntity[];
  expenseNames: ExpenseName[];
  ready: boolean;
}

export type LookupKey = Exclude<keyof LookupState, "ready">;

const EMPTY: LookupState = {
  branches: [],
  couriers: [],
  departments: [],
  categories: [],
  units: [],
  origins: [],
  brands: [],
  areas: [],
  referrals: [],
  items: [],
  customers: [],
  suppliers: [],
  employees: [],
  cashAccounts: [],
  bankAccounts: [],
  loanParties: [],
  expenseHeads: [],
  expenseNames: [],
  ready: false,
};

/**
 * Master data used by pickers all over the app. Loaded once per session and
 * shared, so opening a form does not refetch every list.
 */
export const lookupStore = createStore<LookupState>(EMPTY);

const LOADERS: Record<LookupKey, () => Promise<unknown[]>> = {
  branches: () => posApi.branches.search({}, true),
  couriers: () => posApi.couriers.search({}, true),
  departments: () => posApi.departments.search({}, true),
  categories: () => posApi.categories.search({}, true),
  units: () => posApi.units.search({}, true),
  origins: () => posApi.origins.search({}, true),
  brands: () => posApi.brands.search({}, true),
  areas: () => posApi.areas.search({}, true),
  referrals: () => posApi.referrals.search({}, true),
  items: () => posApi.items.search({}, true),
  customers: () => posApi.customers.search({}, true),
  suppliers: () => posApi.suppliers.search({}, true),
  employees: () => posApi.employees.search({}, true),
  cashAccounts: () => posApi.cashAccounts.search({}, true),
  bankAccounts: () => posApi.bankAccounts.search({}, true),
  loanParties: () => posApi.loanParties.search({}, true),
  expenseHeads: () => posApi.expenseHeads.search({}, true),
  expenseNames: () => posApi.expenseNames.search({}, true),
};

let pending: Promise<void> | null = null;

/** When each list was last fetched, and the fetch in flight, so screens can revalidate without piling up requests. */
const loadedAt: Partial<Record<LookupKey, number>> = {};
const inFlight: Partial<Record<LookupKey, Promise<void>>> = {};

/** A list older than this is refetched in the background when a screen that uses it opens. */
const STALE_MS = 30_000;

/**
 * Lists that arrive within one frame are written to the store together, so the
 * eighteen loads behind `ensure()` re-render subscribers a handful of times, not eighteen.
 */
let batch: Partial<LookupState> = {};
let flush: Promise<void> | null = null;
function commit<K extends LookupKey>(key: K, rows: LookupState[K]): Promise<void> {
  batch[key] = rows;
  flush ??= new Promise((resolve) =>
    setTimeout(() => {
      const patch = batch;
      batch = {};
      flush = null;
      lookupStore.set((state) => ({ ...state, ...patch }));
      resolve();
    }, 16),
  );
  return flush;
}

export const lookups = {
  /** Idempotent: concurrent callers share one round of requests. */
  ensure(): Promise<void> {
    pending ??= Promise.all(
      (Object.keys(LOADERS) as LookupKey[]).map((key) => lookups.refresh(key).catch(() => undefined)),
    ).then(() => lookupStore.set((state) => ({ ...state, ready: true })));
    return pending;
  },

  /** Reload a single list after a screen changes it. Always fetches, so the change is in the result. */
  refresh(key: LookupKey): Promise<void> {
    const request = load(key);
    inFlight[key] = request;
    return request.finally(() => {
      if (inFlight[key] === request) delete inFlight[key];
    });
  },

  /** Refetches a list in the background when it is older than {@link STALE_MS}; the cached copy shows meanwhile. */
  revalidate(key: LookupKey): void {
    if (!pending || inFlight[key] || Date.now() - (loadedAt[key] ?? 0) < STALE_MS) return;
    void lookups.refresh(key).catch(() => undefined);
  },

  /** Reloads every list, e.g. when the tab is returned to, so pickers offer what other users added. */
  refreshAll(): void {
    if (!pending) return;
    for (const key of Object.keys(LOADERS) as LookupKey[]) void lookups.refresh(key).catch(() => undefined);
  },

  /** Drops everything, e.g. on sign-out, so the next user loads fresh lists. */
  reset(): void {
    pending = null;
    for (const key of Object.keys(loadedAt) as LookupKey[]) delete loadedAt[key];
    lookupStore.set(EMPTY);
  },

  get: () => lookupStore.get(),
};

async function load(key: LookupKey): Promise<void> {
  const rows = (await LOADERS[key]()) ?? [];
  loadedAt[key] = Date.now();
  // An unchanged list keeps its array, so pickers and the effects keyed on it
  // (the POS reprices its lines when `items` changes) are left alone.
  const held = key in batch ? batch[key] : lookupStore.get()[key];
  if (JSON.stringify(rows) === JSON.stringify(held)) return;
  await commit(key, rows as LookupState[typeof key]);
}

/**
 * A single lookup list as a signal. Call in a component field or constructor.
 * Opening a screen refetches the lists it reads once they are stale, so records
 * another user (or another screen) added show up without a reload.
 */
export function lookup<K extends keyof LookupState>(key: K): Signal<LookupState[K]> {
  if (key !== "ready") lookups.revalidate(key as LookupKey);
  return watch(lookupStore, (state) => state[key]);
}

/** Cash and bank accounts as one list, tagged by mode, for payment pickers. */
export function paymentAccounts(state: LookupState) {
  return [
    ...state.cashAccounts.map((account) => ({ ...account, mode: "Cash" as const })),
    ...state.bankAccounts.map((account) => ({ ...account, mode: "Bank" as const })),
  ];
}

/** `[{id, name}]` → the name, or an em dash. */
export function nameById(rows: readonly NamedEntity[], id: Id | null | undefined): string {
  return rows.find((row) => row.id === Number(id))?.name ?? "—";
}
