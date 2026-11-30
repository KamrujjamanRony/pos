import { DestroyRef, computed, inject, signal, type Signal } from "@angular/core";

/**
 * A minimal observable value. Module-level stores are app singletons shared by
 * plain TypeScript (the transport, the session, the lookup cache); `watch`
 * turns one into a signal a component can read in its template.
 */
export interface Store<T> {
  get(): T;
  set(next: T | ((previous: T) => T)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      const value = typeof next === "function" ? (next as (previous: T) => T)(state) : next;
      if (Object.is(value, state)) return;
      state = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * A store as a read-only signal. Called in an injection context (a component
 * field or constructor) the subscription ends with that component; anywhere
 * else it lives as long as the app. The selector must return something already
 * held by the store (or a primitive) — never a fresh object.
 */
export function watch<T>(store: Store<T>): Signal<T>;
export function watch<T, S>(store: Store<T>, select: (state: T) => S): Signal<S>;
export function watch<T, S>(store: Store<T>, select?: (state: T) => S): Signal<T | S> {
  const value = signal(store.get());
  const stop = store.subscribe(() => value.set(store.get()));
  try {
    inject(DestroyRef).onDestroy(stop);
  } catch {
    /* outside an injection context: an app-lifetime subscription */
  }
  const read = value.asReadonly();
  return select ? computed(() => select(read())) : read;
}

/** Reads a JSON value from localStorage, tolerating blocked or corrupt storage. */
export function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStorage(key: string, value: unknown): void {
  try {
    if (value === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private browsing or blocked storage — the value just won't persist */
  }
}
