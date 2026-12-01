import { Component, ElementRef, computed, effect, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { customerPrices, priceFor } from '@/lib/customer-prices';
import { CUSTOMER_REQUIRED, describeInvoiceProblem, invoiceTotals } from '@/lib/invoice-totals';
import { amountInWords, clamp, currency, hueOf, initials, money, prettyDate, round2, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Customer, DiscountType, Employee, Item, NamedEntity, PaymentMode, SalesEntry } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName, hasSuperAdminClaim } from '@/lib/session';
import { readStorage, watch, writeStorage } from '@/lib/store';
import { toast } from '@/lib/toast';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiCount } from '@/ui/count';
import { UiIcon } from '@/ui/icon';
import { UiNumberInput, cleanNumber, parseNumber } from '@/ui/number-input';
import { UiBadge, UiEmpty, UiSkeleton } from '@/ui/primitives';
import { UiAutofocus, UiRipple } from '../../shared/directives/motion';

interface CartLine {
  key: string;
  itemId: number;
  itemName: string;
  itemCode: string;
  salesPrice: number;
  quantity: number;
  serialNo: string;
}

type Key = number | string | null;

const LABEL = 'mb-1 block text-[11.5px] font-medium text-muted';
/** The POS branch chosen on this workstation (localStorage). */
export const POS_BRANCH_KEY = 'biopro-pos.pos-branch';

function swatch(name: string): string {
  return `linear-gradient(135deg, oklch(0.5 0.14 ${hueOf(name)}), oklch(0.44 0.17 ${(hueOf(name) + 40) % 360}))`;
}

const toId = (value: Key) => (value === null || value === '' ? null : Number(value));

@Component({
  selector: 'app-pos-terminal',
  imports: [RouterLink, UiButton, UiCombobox, UiCount, UiIcon, UiNumberInput, UiBadge, UiEmpty, UiSkeleton, UiAutofocus, UiRipple],
  template: `
    <!-- Every screen has one h1; the terminal shows none, so it is for screen readers. -->
    <h1 class="sr-only">POS terminal</h1>
    <!-- Confirms a scan or tap without moving focus out of the search box. -->
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ cartAnnouncement() }}</p>
    <div class="xl:grid xl:h-[calc(100dvh-7rem)] xl:min-h-144 xl:grid-cols-[minmax(0,1fr)_25rem] xl:gap-4">
      <!-- Catalogue. Below xl it grows with the page and the cart lives in a sheet. -->
      <section class="surface-card flex flex-col xl:min-h-0 xl:overflow-hidden">
        <header
          class="sticky top-0 z-10 flex flex-wrap items-center gap-2.5 rounded-t-[inherit] border-b border-line bg-surface p-3 sm:gap-3 sm:p-3.5 xl:static"
        >
          <div class="relative min-w-52 flex-1 basis-full sm:basis-auto">
            <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint">
              <ui-icon name="barcode" [size]="16" />
            </span>
            <input
              #searchBox
              uiAutofocus
              type="search"
              aria-keyshortcuts="F2 /"
              enterkeyhint="search"
              class="ctl pl-9"
              placeholder="Scan a code or search the catalogue…"
              [value]="search()"
              (input)="search.set($any($event.target).value)"
              (keydown.enter)="addFirst()"
              aria-label="Search catalogue"
            />
          </div>
          <div class="flex max-w-full shrink-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain" role="group" aria-label="Filter by category">
            <button type="button" [class]="chip(category() === null)" [attr.aria-pressed]="category() === null" (click)="category.set(null)">
              All
            </button>
            @for (c of state().categories; track c.id) {
              <button type="button" [class]="chip(category() === c.id)" [attr.aria-pressed]="category() === c.id" (click)="category.set(c.id)">
                {{ c.name }}
              </button>
            }
          </div>
        </header>

        <div class="p-2.5 sm:p-3.5 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          @if (!state().ready) {
            <div class="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4">
              @for (n of skeletons; track n) {
                <ui-skeleton [count]="1" [height]="96" />
              }
            </div>
          } @else if (visibleItems().length) {
            <div class="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4">
              @for (item of visibleItems(); track item.id; let i = $index) {
                @let count = countOf(item.id);
                @let agreed = prices().get(item.id);
                <button
                  type="button"
                  uiRipple
                  class="stagger group surface-card relative flex min-w-0 flex-col items-start gap-2 overflow-hidden p-2.5 text-left transition-[box-shadow,border-color,transform] duration-200 hover:border-brand/45 hover:shadow-card active:scale-[0.98] sm:p-3"
                  [style.--i]="i < 30 ? i : 30"
                  (click)="addToCart(item)"
                >
                  <div class="flex w-full items-start gap-2 sm:gap-2.5">
                    <span
                      class="grid size-8 shrink-0 place-items-center rounded-lg text-[11px] font-semibold text-white transition-transform duration-200 group-hover:scale-105 sm:size-10 sm:rounded-xl sm:text-[12px]"
                      [style.background]="swatch(item.name)"
                      >{{ initials(item.name) }}</span
                    >
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-[13px] font-medium text-ink sm:text-[13.5px]">{{ item.name }}</span>
                      <span class="block truncate text-[11.5px] text-faint">{{ item.code }} · {{ item.categoryName }}</span>
                    </span>
                  </div>
                  <div class="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span class="num text-[14px] font-semibold text-ink sm:text-[15px]">
                      {{ currency(agreed?.salesPrice ?? item.salesPrice) }}
                      @if (agreed && agreed.salesPrice !== item.salesPrice) {
                        <span class="ml-1.5 text-[11.5px] font-normal text-faint line-through">{{ money(item.salesPrice) }}</span>
                      }
                    </span>
                    @if (count > 0) {
                      <ui-badge tone="brand">{{ count }} in cart</ui-badge>
                    } @else if (agreed) {
                      <ui-badge tone="info">Agreed rate</ui-badge>
                    }
                  </div>
                </button>
              }
            </div>
          } @else if (state().items.length === 0) {
            <ui-empty
              title="No items to sell"
              [message]="ownRecordsOnly
                ? 'The server shows your account only the items it registered. Ask an administrator to check your access.'
                : 'Register items under Catalogue → Items, then they appear here.'"
              icon="search"
            />
          } @else {
            <ui-empty title="Nothing matches that search" message="Try a different code, name or category." icon="search" />
          }
        </div>
      </section>

      <!-- Opens the cart sheet on phones and tablets; pinned to the bottom of the page. -->
      <div class="sticky bottom-3 z-20 mt-3 xl:hidden">
        <button
          #cartTrigger
          type="button"
          class="flex w-full items-center gap-3 rounded-2xl bg-fill-brand px-3.5 py-3 text-left text-white shadow-float transition active:scale-[0.99]"
          aria-controls="pos-cart"
          [attr.aria-expanded]="cartOpen()"
          (click)="openCart()"
        >
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-white/15">
            <ui-icon name="cart" [size]="18" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[14px] font-semibold">Review &amp; pay</span>
            <span class="block truncate text-[12px]">{{ linesLabel() }}</span>
          </span>
          <span class="num shrink-0 text-[16px] font-semibold">{{ currency(net()) }}</span>
          <ui-icon name="chevronUp" [size]="16" class="shrink-0" />
        </button>
      </div>

      @if (cartOpen()) {
        <div class="animate-fade fixed inset-0 z-65 bg-black/55 xl:hidden" aria-hidden="true" (click)="closeCart()"></div>
      }

      <!-- Cart: a bottom sheet on phones, a floating panel on tablets, a column on desktop. -->
      <div
        id="pos-cart"
        [class]="
          'surface-card fixed inset-x-0 bottom-0 z-70 flex max-h-[92dvh] flex-col overflow-hidden rounded-b-none duration-300 ease-out-expo sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-104 sm:rounded-b-xl2 xl:visible xl:static xl:z-auto xl:min-h-0 xl:w-auto xl:translate-x-0 xl:translate-y-0 xl:transition-none ' +
          (cartOpen()
            ? 'visible transition-[translate]'
            : 'invisible translate-y-full transition-[translate,visibility] sm:translate-x-[calc(100%+2rem)] sm:translate-y-0')
        "
        [attr.role]="cartOpen() ? 'dialog' : 'region'"
        [attr.aria-modal]="cartOpen() || null"
        aria-labelledby="pos-cart-title"
      >
        <header class="relative flex items-center gap-3 border-b border-line p-3.5 pt-5 sm:pt-3.5">
          <span class="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-line sm:hidden" aria-hidden="true"></span>
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-text">
            <ui-icon name="cart" [size]="18" />
          </span>
          <div class="min-w-0 flex-1">
            <p id="pos-cart-title" class="text-[14px] font-semibold text-ink">Current sale</p>
            <p class="text-[12px] text-muted">{{ linesLabel() }}</p>
          </div>
          @if (lines().length > 0) {
            <ui-button variant="ghost" size="icon" icon="trash" ariaLabel="Clear cart" (pressed)="clear()" />
          }
          <button
            #cartClose
            type="button"
            class="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink xl:hidden"
            aria-label="Close cart"
            (click)="closeCart()"
          >
            <ui-icon name="close" [size]="16" />
          </button>
        </header>

        <!-- One scroller on small screens; on desktop only the lines scroll once space runs out. -->
        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <!-- Focusable so keyboard users can scroll a long cart (axe scrollable-region-focusable). -->
          <div class="px-3.5 py-3 xl:min-h-40 xl:flex-1 xl:overflow-y-auto" tabindex="0" role="region" aria-label="Cart lines">
            @if (lines().length) {
              <ul class="space-y-2">
                @for (line of lines(); track line.key) {
                  <li class="rounded-xl border border-line bg-surface-2/60 p-2.5" style="animation: pop 0.3s var(--ease-spring) both">
                    <div class="flex items-start gap-2">
                      <div class="min-w-0 flex-1">
                        <p class="truncate text-[13px] font-medium text-ink">{{ line.itemName }}</p>
                        <p class="num text-[11.5px] text-faint">
                          {{ currency(line.salesPrice) }} each{{ prices().has(line.itemId) ? ' · agreed rate' : '' }}
                        </p>
                      </div>
                      <button
                        type="button"
                        class="grid size-8 shrink-0 place-items-center rounded-lg text-faint transition hover:bg-neg-soft hover:text-neg xl:size-6"
                        [attr.aria-label]="'Remove ' + line.itemName"
                        (click)="setQuantity(line.key, 0)"
                      >
                        <ui-icon name="close" [size]="13" />
                      </button>
                    </div>

                    <div class="mt-2 flex items-center justify-between gap-2">
                      <div class="flex items-center rounded-lg border border-line bg-surface">
                        <button
                          type="button"
                          class="grid size-9 place-items-center rounded-l-lg text-muted transition hover:bg-surface-2 hover:text-ink xl:size-7"
                          [attr.aria-label]="'Decrease ' + line.itemName"
                          (click)="setQuantity(line.key, line.quantity - 1)"
                        >
                          <ui-icon name="minus" [size]="13" />
                        </button>
                        <input
                          type="text"
                          inputmode="numeric"
                          autocomplete="off"
                          class="num w-12 self-stretch border-x border-line bg-transparent text-center text-[13px] outline-none xl:w-11"
                          [value]="line.quantity"
                          [attr.aria-label]="line.itemName + ' quantity'"
                          (input)="cleanQuantity($event)"
                          (blur)="commitQuantity(line.key, $event)"
                          (keydown.enter)="commitQuantity(line.key, $event)"
                        />
                        <button
                          type="button"
                          class="grid size-9 place-items-center rounded-r-lg text-muted transition hover:bg-surface-2 hover:text-ink xl:size-7"
                          [attr.aria-label]="'Increase ' + line.itemName"
                          (click)="setQuantity(line.key, line.quantity + 1)"
                        >
                          <ui-icon name="plus" [size]="13" />
                        </button>
                      </div>
                      <span class="num text-[13.5px] font-semibold text-ink">{{ money(line.salesPrice * line.quantity) }}</span>
                    </div>
                  </li>
                }
              </ul>
            } @else {
              <ui-empty title="The cart is empty" message="Pick an item from the catalogue, or scan a barcode into the search box." icon="cart" />
            }
          </div>

          <!-- Totals & payment -->
          <div class="mt-auto shrink-0 space-y-2.5 border-t border-line bg-surface-2/50 p-3.5">
            <div>
              <!-- The sale's stock leaves this branch. Remembered on this workstation. -->
              <label [class]="label" for="pos-branch">Branch</label>
              <select id="pos-branch" class="ctl ctl-sm" (change)="chooseBranch(+$any($event.target).value)">
                @for (branch of state().branches; track branch.id) {
                  <option [value]="branch.id" [selected]="branch.id === branchId()">{{ branch.name }}</option>
                }
              </select>
            </div>

            <div>
              <label [class]="label" for="pos-customer">Customer</label>
              <ui-combobox
                inputId="pos-customer"
                [options]="state().customers"
                [labelOf]="customerLabel"
                [keyOf]="idOf"
                [subOf]="customerSub"
                [(value)]="customerId"
                [compact]="true"
                [dropUp]="true"
                placeholder="Choose a customer"
              />
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div class="min-w-0">
                <label [class]="label" for="pos-employee">Sold by</label>
                <ui-combobox
                  inputId="pos-employee"
                  [options]="state().employees"
                  [labelOf]="employeeLabel"
                  [keyOf]="idOf"
                  [(value)]="employeeId"
                  [compact]="true"
                  [dropUp]="true"
                  placeholder="Employee"
                  searchPlaceholder="Search employees…"
                />
              </div>
              <div class="min-w-0">
                <label [class]="label" for="pos-referred">Referred by</label>
                <ui-combobox
                  inputId="pos-referred"
                  [options]="state().referrals"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [(value)]="referredId"
                  [compact]="true"
                  [dropUp]="true"
                  placeholder="None"
                  searchPlaceholder="Search referrals…"
                />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div class="min-w-0">
                <label [class]="label" for="pos-discount">Discount</label>
                <div class="flex">
                  <ui-number-input
                    inputId="pos-discount"
                    inputClass="ctl ctl-sm min-w-0 rounded-r-none"
                    placeholder="0"
                    [value]="discount()"
                    (valueChange)="discount.set($event); receivedTracks.set(true)"
                  />
                  <button
                    type="button"
                    class="min-w-9 shrink-0 rounded-r-lg border border-l-0 border-line bg-surface px-2 text-[12px] font-semibold text-brand-text transition hover:bg-surface-2"
                    [attr.aria-label]="'Discount type: ' + discountType()"
                    (click)="toggleDiscountType()"
                  >
                    {{ discountType() === 'Percent' ? '%' : '৳' }}
                  </button>
                </div>
              </div>
              <div class="min-w-0">
                <label [class]="label" for="pos-mode">Mode</label>
                <select id="pos-mode" class="ctl ctl-sm" [value]="paymentMode()" (change)="paymentMode.set($any($event.target).value)">
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                </select>
              </div>
            </div>

            <div>
              <label [class]="label" for="pos-account">Account</label>
              <select
                id="pos-account"
                class="ctl ctl-sm"
                [value]="paymentAccountId() ?? ''"
                (change)="paymentAccountId.set(+$any($event.target).value || null)"
              >
                @for (account of accounts(); track account.id) {
                  <option [value]="account.id">{{ account.name }}</option>
                }
              </select>
            </div>

            <dl class="space-y-1 pt-1 text-[13px]">
              <div class="flex justify-between">
                <dt class="text-muted">Subtotal</dt>
                <dd class="num font-medium text-ink">{{ money(gross()) }}</dd>
              </div>
              @if (discountValue() > 0) {
                <div class="flex justify-between">
                  <dt class="text-muted">Discount</dt>
                  <dd class="num font-medium text-neg">− {{ money(discountValue()) }}</dd>
                </div>
              }
              <div class="flex items-baseline justify-between border-t border-line pt-2">
                <dt class="text-[13px] font-semibold text-ink">Payable</dt>
                <dd class="text-[22px] font-semibold tracking-tight text-ink">
                  <span class="mr-0.5 text-[14px] text-faint">৳</span>
                  <ui-count [value]="net()" format="money" [duration]="450" />
                </dd>
              </div>
            </dl>
            @if (problem()) {
              <p class="text-[12px] font-medium text-warn" role="alert">{{ problem() }}</p>
            }

            <div>
              <label [class]="label" for="pos-received">Amount received</label>
              <div class="flex gap-1.5">
                <ui-number-input inputId="pos-received" [value]="shownReceived()" (valueChange)="received.set($event); receivedTracks.set(false)" />
                <button
                  type="button"
                  class="shrink-0 rounded-xl border border-line bg-surface px-3 text-[12px] font-semibold text-brand-text transition hover:bg-surface-2"
                  (click)="receivedTracks.set(true)"
                >
                  Exact
                </button>
              </div>
              <p [class]="'mt-1.5 text-[12px] ' + (change() >= 0 ? 'text-muted' : 'text-warn')">
                @if (change() >= 0) {
                  Change to return <span class="num font-semibold text-ink">{{ money(change()) }}</span>
                } @else {
                  Remaining due <span class="num font-semibold text-warn">{{ money(-change()) }}</span>
                }
              </p>
            </div>
          </div>
        </div>

        <!-- Pinned, so the sale can be completed without scrolling the sheet to the end. -->
        <div class="shrink-0 border-t border-line bg-surface-2/50 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <ui-button variant="primary" size="lg" [block]="true" icon="checkCircle" [disabled]="!lines().length" [loading]="saving()" (pressed)="checkout()">
            Complete sale
          </ui-button>
          <!-- Keyboard-first: the shortcuts handled in onKey(). -->
          <p class="mt-2 hidden flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-faint sm:flex">
            <span><kbd class="rounded border border-line px-1 font-mono text-[10px] text-muted">F2</kbd> search</span>
            <span><kbd class="rounded border border-line px-1 font-mono text-[10px] text-muted">F3</kbd> customer</span>
            <span><kbd class="rounded border border-line px-1 font-mono text-[10px] text-muted">F4</kbd> received</span>
            <span><kbd class="rounded border border-line px-1 font-mono text-[10px] text-muted">F9</kbd> complete</span>
            <span><kbd class="rounded border border-line px-1 font-mono text-[10px] text-muted">Esc</kbd> close</span>
          </p>
        </div>
      </div>
    </div>

    <!-- Receipt confirmation -->
    @if (lastInvoice(); as invoice) {
      <div
        class="animate-fade fixed inset-0 z-[95] grid grid-cols-1 place-items-center bg-black/60 p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Sale completed"
        (click)="newSale()"
      >
        <div #receipt class="animate-pop w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-surface shadow-float" (click)="$event.stopPropagation()">
          <div class="flex flex-col items-center gap-3 border-b border-line px-6 py-7 text-center">
            <span class="animate-pulse-ring grid size-14 place-items-center rounded-full bg-pos-soft text-pos">
              <ui-icon name="checkCircle" [size]="28" />
            </span>
            <div>
              <p class="text-[16px] font-semibold text-ink">Sale completed</p>
              <p class="mt-0.5 font-mono text-[13px] text-brand-text">{{ invoice.invoiceNo }}</p>
            </div>
          </div>
          <dl class="space-y-2 px-6 py-5 text-[13px]">
            <div class="flex justify-between">
              <dt class="text-muted">Customer</dt>
              <dd class="font-medium text-ink">{{ invoice.customerName || 'Walk-in' }}</dd>
            </div>
            @if (invoice.branchName) {
              <div class="flex justify-between">
                <dt class="text-muted">Branch</dt>
                <dd class="font-medium text-ink">{{ invoice.branchName }}</dd>
              </div>
            }
            <div class="flex justify-between">
              <dt class="text-muted">Net amount</dt>
              <dd class="num font-medium text-ink">{{ currency(invoice.netAmount) }}</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-muted">Received</dt>
              <dd class="num font-medium text-ink">{{ currency(invoice.receiveAmount) }}</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-muted">Due</dt>
              <dd [class]="'num font-medium ' + ((invoice.dueAmount ?? 0) > 0 ? 'text-warn' : 'text-pos')">{{ currency(invoice.dueAmount) }}</dd>
            </div>
          </dl>
          <div class="flex flex-col gap-2 border-t border-line px-5 py-3.5">
            <div class="flex gap-2">
              <ui-button variant="outline" icon="printer" [block]="true" (pressed)="printReceipt(invoice)">Print receipt</ui-button>
              <ui-button variant="outline" icon="file" [block]="true" (pressed)="printInvoice(invoice)">A4 invoice</ui-button>
            </div>
            <div class="flex gap-2">
              <a [class]="outlineLink + ' flex-1'" routerLink="/sales/invoices">Open invoice list</a>
              <ui-button variant="primary" [block]="true" (pressed)="newSale()">New sale</ui-button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  host: {
    '(document:keydown)': 'onKey($event)',
    '(window:resize)': 'onResize()',
  },
})
export class PosTerminalPage {
  protected readonly label = LABEL;
  protected readonly skeletons = [0, 1, 2, 3, 4, 5, 6, 7];
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly currency = currency;
  protected readonly money = money;
  protected readonly initials = initials;
  protected readonly swatch = swatch;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly customerLabel = (row: Customer) => row.customerName;
  protected readonly customerSub = (row: Customer) => row.contactNumber;
  protected readonly employeeLabel = (row: Employee) => row.employeeName;

  protected readonly state = watch(lookupStore);
  /** Non-admin tokens only see rows they posted themselves (KNOWN_ISSUES B10). */
  protected readonly ownRecordsOnly = !hasSuperAdminClaim();
  /**
   * The branch the stock leaves. The API lists branches by name, so "the first one"
   * was an accident of spelling; the cashier picks it and this workstation remembers it.
   */
  private readonly chosenBranch = signal<number | null>(readStorage<number | null>(POS_BRANCH_KEY, null));
  protected readonly branchId = computed(() => {
    const branches = this.state().branches;
    const chosen = this.chosenBranch();
    return branches.some((branch) => branch.id === chosen) ? chosen : (branches[0]?.id ?? null);
  });
  protected readonly search = signal('');
  protected readonly category = signal<number | null>(null);
  protected readonly lines = signal<CartLine[]>([]);
  /** What the last add did, for screen readers. */
  protected readonly cartAnnouncement = signal('');
  protected readonly customerId = signal<Key>(null);
  protected readonly employeeId = signal<Key>(null);
  protected readonly referredId = signal<Key>(null);
  protected readonly discount = signal(0);
  protected readonly discountType = signal<DiscountType>('Percent');
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly received = signal(0);
  protected readonly saving = signal(false);
  protected readonly lastInvoice = signal<SalesEntry | null>(null);
  private readonly lastLines = signal<CartLine[]>([]);
  /** The cart sheet on phones and tablets; on desktop the cart is always on screen. */
  protected readonly cartOpen = signal(false);
  /** False once the cashier types an amount, so it stops tracking the payable. */
  protected readonly receivedTracks = signal(true);

  private readonly cartTrigger = viewChild<ElementRef<HTMLButtonElement>>('cartTrigger');
  private readonly cartClose = viewChild<ElementRef<HTMLButtonElement>>('cartClose');
  private readonly receipt = viewChild<ElementRef<HTMLElement>>('receipt');
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  protected readonly prices = customerPrices(() => this.customerId()).book;

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );

  protected readonly visibleItems = computed(() => {
    const needle = this.search().trim().toLowerCase();
    const category = this.category();
    return this.state()
      .items.filter((item) => (category ? item.categoryId === category : true))
      .filter((item) => (needle ? `${item.name} ${item.code} ${item.model} ${item.brandName ?? ''}`.toLowerCase().includes(needle) : true));
  });

  /**
   * The API's totals rules (`invoiceTotals`), with change: anything tendered over the
   * payable is handed back and only the payable is posted as `receiveAmount`.
   */
  protected readonly totals = computed(() => {
    const lines = this.lines();
    const discount = this.discount();
    const discountType = this.discountType();
    // Keeps "received" tracking the payable while the cashier is still building the cart.
    const tendered = this.receivedTracks()
      ? Math.max(0, invoiceTotals(lines, discount, discountType, 0).netTotal)
      : this.received();
    return invoiceTotals(lines, discount, discountType, tendered, true);
  });
  protected readonly gross = computed(() => this.totals().total);
  protected readonly discountValue = computed(() => this.totals().discountAmount);
  protected readonly net = computed(() => Math.max(0, this.totals().netTotal));
  private readonly totalQuantity = computed(() => this.lines().reduce((total, line) => total + line.quantity, 0));
  protected readonly shownReceived = computed(() => (this.receivedTracks() ? this.net() : this.received()));
  /** Positive: change to hand back. Negative: what stays due on the invoice. */
  protected readonly change = computed(() => {
    const { change, totalDue } = this.totals();
    // Exact payment is 0, not -0 (which printed as "Change to return -0.00").
    return change > 0 ? change : totalDue > 0 ? -totalDue : 0;
  });
  /** What the API would refuse, said before the cashier presses Complete sale. */
  protected readonly problem = computed(() => {
    const [first] = this.totals().problems;
    return first ? describeInvoiceProblem(first) : '';
  });
  protected readonly linesLabel = computed(() => {
    const count = this.lines().length;
    return `${count} ${count === 1 ? 'line' : 'lines'} · ${this.totalQuantity()} ${this.totalQuantity() === 1 ? 'unit' : 'units'}`;
  });

  constructor() {
    void lookups.ensure();

    // Default the payment account once the account lists arrive or the mode changes.
    effect(() => {
      const accounts = this.accounts();
      const current = this.paymentAccountId();
      if (accounts.length && !accounts.some((a) => a.id === current)) this.paymentAccountId.set(accounts[0].id);
    });

    // Credit the sale to the first employee until the cashier picks someone else.
    effect(() => {
      const first = this.state().employees[0]?.id;
      if (first !== undefined) untracked(() => this.employeeId.update((current) => current ?? first));
    });

    // A customer's agreed rates replace list prices on everything already rung up.
    effect(() => {
      const prices = this.prices();
      const items = this.state().items;
      untracked(() =>
        this.lines.update((current) =>
          current.map((line) => {
            const item = items.find((candidate) => candidate.id === line.itemId);
            return item ? { ...line, salesPrice: priceFor(item, prices) } : line;
          }),
        ),
      );
    });

    // The receipt's first action takes focus, so Enter prints it.
    effect(() => {
      const receipt = this.receipt()?.nativeElement;
      if (receipt) requestAnimationFrame(() => receipt.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
    });
  }

  protected chip(active: boolean): string {
    return `shrink-0 rounded-lg px-3 py-2 text-[13px] font-medium whitespace-nowrap transition ${
      active ? 'bg-fill-brand text-white shadow-soft' : 'bg-surface-2 text-muted hover:text-ink'
    }`;
  }

  protected countOf(itemId: number): number {
    return this.lines()
      .filter((line) => line.itemId === itemId)
      .reduce((total, line) => total + line.quantity, 0);
  }

  protected addFirst(): void {
    const first = this.visibleItems()[0];
    if (!first) return;
    this.addToCart(first);
    this.search.set('');
  }

  protected addToCart(item: Item): void {
    const prices = this.prices();
    this.lines.update((current) => {
      const existing = current.find((line) => line.itemId === item.id);
      if (existing) {
        return current.map((line) => (line.key === existing.key ? { ...line, quantity: line.quantity + 1 } : line));
      }
      return [
        ...current,
        {
          key: `${item.id}-${Date.now()}`,
          itemId: item.id,
          itemName: item.name,
          itemCode: item.code,
          salesPrice: priceFor(item, prices),
          quantity: 1,
          serialNo: '',
        },
      ];
    });
    this.receivedTracks.set(true);
    this.cartAnnouncement.set(`${item.name} added, ${this.countOf(item.id)} in cart. Payable ${currency(this.net())}.`);
  }

  protected setQuantity(key: string, quantity: number): void {
    this.lines.update((current) =>
      current
        .map((line) => (line.key === key ? { ...line, quantity: clamp(quantity, 0, 9999) } : line))
        .filter((line) => line.quantity > 0),
    );
    this.receivedTracks.set(true);
  }

  protected cleanQuantity(event: Event): void {
    const field = event.target as HTMLInputElement;
    field.value = cleanNumber(field.value, { integer: true });
  }

  protected commitQuantity(key: string, event: Event): void {
    const field = event.target as HTMLInputElement;
    this.setQuantity(key, parseNumber(field.value));
    const line = this.lines().find((candidate) => candidate.key === key);
    if (line) field.value = String(line.quantity);
  }

  protected toggleDiscountType(): void {
    this.discountType.set(this.discountType() === 'Percent' ? 'Tk' : 'Percent');
    this.receivedTracks.set(true);
  }

  protected clear(): void {
    this.lines.set([]);
    this.discount.set(0);
    this.received.set(0);
    this.receivedTracks.set(true);
  }

  protected openCart(): void {
    this.cartOpen.set(true);
    requestAnimationFrame(() => this.cartClose()?.nativeElement.focus());
  }

  protected closeCart(restoreFocus = true): void {
    this.cartOpen.set(false);
    if (restoreFocus) this.cartTrigger()?.nativeElement.focus();
  }

  /**
   * Keyboard-first selling:
   * F2 or / → search · F3 → customer · F4 → amount received · F9 or Ctrl+Enter → complete sale ·
   * Esc → close the receipt (starting a new sale) or the cart sheet, unless a popup inside already used it.
   * On narrow screens the cart is a sheet, so F3/F4/F9 open it first.
   */
  protected onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const typing = event.target instanceof HTMLElement && !!event.target.closest('input, textarea, select, [contenteditable=true]');
    if (event.key === 'Escape') {
      if (this.lastInvoice()) this.newSale();
      else if (this.cartOpen()) this.closeCart();
      return;
    }
    // While the receipt is up, its own buttons own the keyboard.
    if (this.lastInvoice()) return;
    if (event.key === 'F2' || (event.key === '/' && !typing)) {
      event.preventDefault();
      this.focusSearch();
    } else if (event.key === 'F3') {
      event.preventDefault();
      this.focusInCart('pos-customer');
    } else if (event.key === 'F4') {
      event.preventDefault();
      this.focusInCart('pos-received', true);
    } else if (event.key === 'F9' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      if (this.lines().length && !this.saving()) void this.checkout();
    }
  }

  /** Clears the receipt and puts the cursor back in the search box for the next customer. */
  protected newSale(): void {
    this.lastInvoice.set(null);
    this.focusSearch();
  }

  private focusSearch(): void {
    if (this.cartOpen()) this.closeCart(false);
    requestAnimationFrame(() => {
      const box = this.searchBox()?.nativeElement;
      box?.focus();
      box?.select();
    });
  }

  /** Focuses a control in the cart, opening the sheet first on narrow screens. */
  private focusInCart(id: string, select = false): void {
    if (!matchMedia('(min-width: 80rem)').matches && !this.cartOpen()) this.cartOpen.set(true);
    // Twice: once for the sheet to render, once for its contents.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const control = document.getElementById(id);
        control?.focus();
        if (select && control instanceof HTMLInputElement) control.select();
      }),
    );
  }

  /** Growing the window to desktop puts the cart back in its column, so drop the sheet. */
  protected onResize(): void {
    if (matchMedia('(min-width: 80rem)').matches) this.cartOpen.set(false);
  }

  /** The lines as they were rung up, falling back to what the API echoed back. */
  private receiptLines(invoice: SalesEntry) {
    const lastLines = this.lastLines();
    const source = lastLines.length
      ? lastLines.map((line) => ({ name: line.itemName, serialNo: line.serialNo, quantity: line.quantity, rate: line.salesPrice }))
      : invoice.details.map((line) => ({
          name: line.itemName ?? 'Item',
          serialNo: line.serialNo,
          quantity: line.quantity,
          rate: line.salesPrice,
        }));
    return source.map((line) => ({
      name: line.name,
      note: line.serialNo || undefined,
      quantity: line.quantity,
      rate: line.rate,
      amount: round2(line.rate * line.quantity),
    }));
  }

  /** 80mm till receipt for the customer standing at the counter. */
  protected printReceipt(invoice: SalesEntry): void {
    const less = (invoice.grossAmount ?? 0) - (invoice.netAmount ?? 0);
    print.receipt({
      documentNo: invoice.invoiceNo,
      filename: `receipt-${invoice.invoiceNo}`,
      meta: [
        { label: 'Date', value: prettyDate(invoice.invoiceDate) },
        { label: 'Customer', value: invoice.customerName || 'Walk-in' },
        { label: 'Payment', value: invoice.paymentMode },
      ],
      lines: this.receiptLines(invoice),
      totals: [
        { label: 'Gross', value: money(invoice.grossAmount) },
        ...(less > 0.005 ? [{ label: 'Discount', value: `- ${money(less)}` }] : []),
        { label: 'Net', value: currency(invoice.netAmount), strong: true },
        { label: 'Received', value: money(invoice.receiveAmount) },
        { label: 'Due', value: money(invoice.dueAmount) },
      ],
    });
  }

  /** The same sale on a letterhead, for a customer who wants an A4 invoice. */
  protected printInvoice(invoice: SalesEntry): void {
    const less = (invoice.grossAmount ?? 0) - (invoice.netAmount ?? 0);
    print.document({
      title: 'Sales invoice',
      documentNo: invoice.invoiceNo,
      status: (invoice.dueAmount ?? 0) > 0.5 ? 'Due' : 'Paid',
      filename: `invoice-${invoice.invoiceNo}`,
      meta: [
        { label: 'Date', value: prettyDate(invoice.invoiceDate) },
        { label: 'Branch', value: invoice.branchName ?? '—' },
        { label: 'Payment', value: invoice.paymentMode },
      ],
      parties: [{ heading: 'Billed to', lines: [invoice.customerName || 'Walk-in customer'] }],
      section: {
        columns: [
          { key: 'Item', align: 'left' },
          { key: 'Serial', align: 'left' },
          { key: 'Qty', align: 'right' },
          { key: 'Rate', align: 'right' },
          { key: 'Amount', align: 'right' },
        ],
        rows: this.receiptLines(invoice).map((line) => ({
          Item: line.name,
          Serial: line.note ?? '',
          Qty: line.quantity,
          Rate: line.rate,
          Amount: line.amount,
        })),
        totals: { Amount: invoice.grossAmount ?? 0 },
      },
      totals: [
        { label: 'Gross', value: currency(invoice.grossAmount) },
        { label: 'Discount', value: `− ${currency(less)}` },
        { label: 'Net payable', value: currency(invoice.netAmount), strong: true },
        { label: 'Received', value: currency(invoice.receiveAmount) },
        { label: 'Due', value: currency(invoice.dueAmount) },
      ],
      amountInWords: amountInWords(invoice.netAmount),
      signatures: ['Received by', 'For the counter'],
    });
  }

  protected chooseBranch(id: number): void {
    this.chosenBranch.set(id || null);
    writeStorage(POS_BRANCH_KEY, id || undefined);
  }

  protected async checkout(): Promise<void> {
    const snapshot = this.lines();
    if (!snapshot.length) return;
    const totals = this.totals();
    if (totals.problems.length) {
      toast.warn('Check the sale', describeInvoiceProblem(totals.problems[0]));
      return;
    }
    const branchId = this.branchId();
    if (branchId === null) {
      toast.warn('No branch', 'Add a branch under Administration → Branches before selling.');
      return;
    }
    if (toId(this.customerId()) === null) {
      toast.warn(CUSTOMER_REQUIRED.title, CUSTOMER_REQUIRED.message);
      this.focusInCart('pos-customer');
      return;
    }
    this.saving.set(true);
    // Kept for the receipt: `clear()` empties the cart the moment the sale posts.
    try {
      const invoice = await posApi.sales.create({
        invoiceDate: today(),
        branchId,
        customerId: toId(this.customerId()),
        byReferredId: toId(this.referredId()),
        byEmployeeId: toId(this.employeeId()),
        courierNameId: null,
        courierCondition: 0,
        details: snapshot.map(({ itemId, salesPrice, quantity, serialNo }) => ({ itemId, salesPrice, quantity, serialNo })),
        discount: this.discount(),
        discountType: this.discountType(),
        receiveAmount: totals.received,
        paymentMode: this.paymentMode(),
        paymentAccountId: this.paymentAccountId(),
        remarks: 'Counter sale',
        postBy: currentUserName(),
      });
      this.lastInvoice.set(invoice);
      this.lastLines.set(snapshot);
      toast.success('Sale recorded', `${invoice.invoiceNo} · ${currency(invoice.netAmount)}`);
      this.clear();
      // The receipt dialog takes over, so focus stays with it rather than the trigger.
      this.closeCart(false);
      this.customerId.set(null);
      // The same cashier rings up the next sale; the referral belonged to this customer.
      this.referredId.set(null);
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }
}
