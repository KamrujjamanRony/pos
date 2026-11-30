import { describe, expect, it } from 'vitest';
import { createStore, watch } from './store';

describe('createStore', () => {
  it('notifies subscribers of a change, and not of an identical value', () => {
    const store = createStore(1);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set(2);
    store.set(2);
    store.set((n) => n + 1);
    expect(store.get()).toBe(3);
    expect(calls).toBe(2);
  });
});

describe('watch', () => {
  it('mirrors a store as a signal outside an injection context', () => {
    const store = createStore({ count: 1 });
    const count = watch(store, (state) => state.count);
    expect(count()).toBe(1);
    store.set({ count: 5 });
    expect(count()).toBe(5);
  });
});
