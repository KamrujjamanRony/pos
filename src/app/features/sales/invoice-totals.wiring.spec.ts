import type { Signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupStore, lookups } from '@/lib/lookups';
import type { CashAccount, Customer, DiscountType, Item, NamedEntity, SalesEntry } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { toast } from '@/lib/toast';
import { POS_BRANCH_KEY, PosTerminalPage } from '../pos/pos-terminal';
import { SalesFormPage } from './sales-form';

/** The POS and invoice form post what `invoiceTotals` says, and stop what the API would refuse. */

const ANALYSER = { id: 1, code: 'AN-001', name: 'Analyser', model: 'X', categoryId: 2, salesPrice: 1250.5 } as Item;

/** A registered customer: the API refuses a sale without one (B12). */
const CUSTOMER = { id: 5, customerName: 'Walk-in', contactNumber: '00000000000' } as Customer;

interface Totals {
  customerId: WritableSignal<number | string | null>;
  discount: WritableSignal<number>;
  discountType: WritableSignal<DiscountType>;
  net: Signal<number>;
  problem: Signal<string>;
}
interface PosHarness extends Totals {
  addToCart(item: Item): void;
  received: WritableSignal<number>;
  receivedTracks: WritableSignal<boolean>;
  change: Signal<number>;
  checkout(): Promise<void>;
}
interface FormHarness extends Totals {
  addItem(item: Item): void;
  receiveAmount: WritableSignal<number>;
  due: Signal<number>;
  save(): Promise<void>;
}

let create: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(lookups, 'ensure').mockResolvedValue(undefined);
  lookupStore.set((state) => ({
    ...state,
    items: [ANALYSER],
    customers: [CUSTOMER],
    branches: [{ id: 1, name: 'Main' } as NamedEntity],
    cashAccounts: [{ id: 7, name: 'Counter cash' } as CashAccount],
    ready: true,
  }));
  create = vi.spyOn(posApi.sales, 'create').mockResolvedValue({ invoiceNo: 'BLI00000001', netAmount: 0 } as SalesEntry);
  vi.spyOn(posApi.customerItemPrices, 'search').mockResolvedValue([]);
  warn = vi.spyOn(toast, 'warn').mockReturnValue(0);
  vi.spyOn(toast, 'success').mockReturnValue(0);
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
});

afterEach(() => vi.restoreAllMocks());

async function mount<T>(component: new () => unknown, customerId: number | null = CUSTOMER.id): Promise<T> {
  const fixture = TestBed.createComponent(component);
  (fixture.componentInstance as Totals).customerId.set(customerId);
  await fixture.whenStable();
  return fixture.componentInstance as T;
}

describe('Customer is required (API refuses customerId: null, B12)', () => {
  // jsdom has no matchMedia; the POS asks it whether the cart is a sheet before focusing the customer box.
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
  afterEach(() => vi.unstubAllGlobals());

  it('POS: refuses to complete a sale without a customer and sends no request', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage, null);
    pos.addToCart(ANALYSER);
    await pos.checkout();
    expect(create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('Choose a customer', expect.stringContaining('Walk-in'));
  });

  it('POS: posts the chosen customer id', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage);
    pos.addToCart(ANALYSER);
    await pos.checkout();
    expect(create.mock.calls[0][0]).toMatchObject({ customerId: 5 });
  });

  it('Invoice form: refuses to save without a customer and sends no request', async () => {
    const form = await mount<FormHarness>(SalesFormPage, null);
    form.addItem(ANALYSER);
    form.receiveAmount.set(0);
    await form.save();
    expect(create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('Choose a customer', expect.any(String));
  });
});

describe('POS terminal totals', () => {
  it('gives change for overpayment and posts only the payable as receiveAmount', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage);
    pos.addToCart(ANALYSER);
    pos.addToCart(ANALYSER); // 2 × 1,250.50 = 2,501.00
    pos.discount.set(10); // 10% → 250.10 off → 2,250.90
    pos.received.set(3000);
    pos.receivedTracks.set(false);
    expect(pos.net()).toBe(2250.9);
    expect(pos.change()).toBe(749.1);

    await pos.checkout();
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).toMatchObject({ discount: 10, discountType: 'Percent', receiveAmount: 2250.9 });
  });

  it('posts a part payment as is and shows the rest as due', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage);
    pos.addToCart(ANALYSER);
    pos.discount.set(0);
    pos.received.set(1000);
    pos.receivedTracks.set(false);
    expect(pos.change()).toBe(-250.5);
    await pos.checkout();
    expect(create.mock.calls[0][0]).toMatchObject({ receiveAmount: 1000 });
  });

  it('shows exact payment as 0 change, never -0', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage);
    pos.addToCart(ANALYSER);
    pos.discount.set(0);
    expect(Object.is(pos.change(), 0)).toBe(true); // received tracks the payable
    pos.received.set(1250.5);
    pos.receivedTracks.set(false);
    expect(Object.is(pos.change(), 0)).toBe(true);
  });

  it('refuses a discount above the total without calling the API', async () => {
    const pos = await mount<PosHarness>(PosTerminalPage);
    pos.addToCart(ANALYSER);
    pos.discountType.set('Tk');
    pos.discount.set(5000);
    expect(pos.problem()).toContain('discount');
    await pos.checkout();
    expect(create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('Sales invoice form totals', () => {
  it('refuses overpayment without calling the API', async () => {
    const form = await mount<FormHarness>(SalesFormPage);
    form.addItem(ANALYSER);
    form.receiveAmount.set(1300);
    expect(form.problem()).toContain('more than the net total');
    await form.save();
    expect(create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('refuses a percent discount above 100', async () => {
    const form = await mount<FormHarness>(SalesFormPage);
    form.addItem(ANALYSER);
    form.discount.set(120);
    form.receiveAmount.set(0);
    await form.save();
    expect(create).not.toHaveBeenCalled();
  });

  it('posts the API figures for a valid invoice', async () => {
    const form = await mount<FormHarness>(SalesFormPage);
    form.addItem(ANALYSER);
    form.discountType.set('Tk');
    form.discount.set(0.5);
    form.receiveAmount.set(1000);
    expect(form.net()).toBe(1250);
    expect(form.due()).toBe(250);
    await form.save();
    expect(create.mock.calls[0][0]).toMatchObject({ discount: 0.5, discountType: 'Tk', receiveAmount: 1000 });
  });
});

describe('POS branch', () => {
  interface BranchHarness extends PosHarness {
    branchId: Signal<number | null>;
    chooseBranch(id: number): void;
  }
  // The API lists branches by name, so the first one is not necessarily the counter's branch.
  const BRANCHES = [{ id: 2, name: 'Chattogram' }, { id: 1, name: 'Dhaka' }] as NamedEntity[];

  beforeEach(() => {
    localStorage.removeItem(POS_BRANCH_KEY);
    lookupStore.set((state) => ({ ...state, branches: BRANCHES }));
  });

  it('posts the branch chosen on the screen and remembers it for this workstation', async () => {
    const pos = await mount<BranchHarness>(PosTerminalPage);
    expect(pos.branchId()).toBe(2); // nothing chosen yet: the first listed
    pos.chooseBranch(1);
    pos.addToCart(ANALYSER);
    await pos.checkout();
    expect(create.mock.calls[0][0]).toMatchObject({ branchId: 1 });
    expect(JSON.parse(localStorage.getItem(POS_BRANCH_KEY) ?? 'null')).toBe(1);
  });

  it('restores the remembered branch, and ignores one that no longer exists', async () => {
    localStorage.setItem(POS_BRANCH_KEY, '1');
    expect((await mount<BranchHarness>(PosTerminalPage)).branchId()).toBe(1);
    localStorage.setItem(POS_BRANCH_KEY, '99');
    expect((await mount<BranchHarness>(PosTerminalPage)).branchId()).toBe(2);
  });
});
