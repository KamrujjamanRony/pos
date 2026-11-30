import { effect, signal, type Signal } from "@angular/core";
import { ApiError } from "./api";
import type { CustomerItemPrice, Id, Item } from "./models";
import { posApi } from "./pos-api";

/** itemId → the customer's agreed rate. */
export type PriceBook = ReadonlyMap<Id, CustomerItemPrice>;

const EMPTY: PriceBook = new Map();

/** Keyed by customer id, so switching back and forth on a form costs one request each. */
const cache = new Map<Id, Promise<PriceBook>>();

/** Set once the server answers that the price-list route does not exist; list prices apply. */
let unavailable = false;

function load(customerId: Id): Promise<PriceBook> {
  if (unavailable) return Promise.resolve(EMPTY);
  let pending = cache.get(customerId);
  if (!pending) {
    // Silent: a sales form must keep working at list prices if the rates cannot be read.
    pending = posApi.customerItemPrices
      .search({ customerId }, true)
      .then((rows) => new Map(rows.filter((row) => row.customerId === customerId || row.customerId == null).map((row) => [row.itemId, row])))
      .catch((error: unknown) => {
        cache.delete(customerId);
        if (error instanceof ApiError && error.missingEndpoint) unavailable = true;
        throw error;
      });
    cache.set(customerId, pending);
  }
  return pending;
}

/** Forget a customer's cached rates after their price list is edited. */
export function invalidateCustomerPrices(customerId?: Id | null): void {
  if (customerId == null) cache.clear();
  else cache.delete(customerId);
}

/**
 * The customer's price list, as the sales screens see it. Hospitals and clinics
 * buy at negotiated rates, so picking a customer reprices the lines that have
 * a rate on file; everything else falls back to the item's own sales price.
 * Call in an injection context; it follows `customerId` as it changes.
 */
export function customerPrices(customerId: () => Id | string | null | undefined): {
  book: Signal<PriceBook>;
  loading: Signal<boolean>;
} {
  const book = signal<PriceBook>(EMPTY);
  const loading = signal(false);
  effect((onCleanup) => {
    const raw = customerId();
    const id = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    if (id === null) {
      book.set(EMPTY);
      loading.set(false);
      return;
    }
    let live = true;
    book.set(EMPTY);
    loading.set(true);
    load(id)
      .then((rows) => {
        if (!live) return;
        book.set(rows);
        loading.set(false);
      })
      .catch(() => {
        if (!live) return;
        book.set(EMPTY);
        loading.set(false);
      });
    onCleanup(() => {
      live = false;
    });
  });
  return { book: book.asReadonly(), loading: loading.asReadonly() };
}

/** The rate a customer pays for an item: their agreed price, else the list price. */
export function priceFor(item: Pick<Item, "id" | "salesPrice">, book: PriceBook): number {
  return book.get(item.id)?.salesPrice ?? item.salesPrice;
}
