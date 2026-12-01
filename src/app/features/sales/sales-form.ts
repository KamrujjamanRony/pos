import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { customerPrices, priceFor } from '@/lib/customer-prices';
import { amountInWords, clamp, currency, money, prettyDate, round2, today } from '@/lib/format';
import { CUSTOMER_REQUIRED, describeInvoiceProblem, invoiceTotals } from '@/lib/invoice-totals';
import { lookupStore, lookups } from '@/lib/lookups';
import {
  COURIER_CONDITIONS,
  type Customer,
  type DiscountType,
  type Employee,
  type Item,
  type NamedEntity,
  type PaymentMode,
  type SalesEntry,
} from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { UiButton, buttonClass } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiCount } from '@/ui/count';
import { UiIcon } from '@/ui/icon';
import { UiNumberInput } from '@/ui/number-input';
import { UiBadge, UiCard, UiEmpty, UiField, UiPageHeader } from '@/ui/primitives';

interface EditableLine {
  key: string;
  itemId: number | null;
  itemName: string;
  salesPrice: number;
  quantity: number;
  serialNo: string;
  /** Set once the rate is typed by hand, so a customer change leaves it alone. */
  manualPrice: boolean;
}

type Key = number | string | null;

let lineSeed = 0;
const nextKey = () => `line-${lineSeed++}`;
const toId = (value: Key) => (value === null || value === '' ? null : Number(value));

const TH = 'px-2 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

@Component({
  selector: 'app-sales-form',
  imports: [RouterLink, UiButton, UiCombobox, UiCount, UiIcon, UiNumberInput, UiBadge, UiCard, UiEmpty, UiField, UiPageHeader],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="receipt"
        [title]="isEdit ? 'Edit invoice ' + documentNo() : 'New sales invoice'"
        subtitle="Stock leaves the branch and the customer ledger moves the moment this is saved."
      >
        <a [class]="ghostLink" routerLink="/sales/invoices">Cancel</a>
        <ui-button variant="outline" icon="printer" [disabled]="!lines().length" (pressed)="printPdf()">Print / PDF</ui-button>
        <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!lines().length || !loaded()" (pressed)="save()">
          {{ isEdit ? 'Save invoice' : 'Post invoice' }}
        </ui-button>
      </ui-page-header>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="space-y-4">
          <ui-card heading="Document" icon="file">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <ui-field label="Invoice date" for="sf-date" [required]="true">
                <input id="sf-date" type="date" class="ctl" [value]="invoiceDate()" (input)="invoiceDate.set($any($event.target).value)" />
              </ui-field>

              <ui-field label="Branch" for="sf-branch" [required]="true">
                <ui-combobox
                  inputId="sf-branch"
                  [options]="state().branches"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [(value)]="branchId"
                  placeholder="Select a branch"
                />
              </ui-field>

              <ui-field label="Customer" for="sf-customer" [hint]="customerHint()" [required]="true">
                <ui-combobox
                  inputId="sf-customer"
                  [options]="state().customers"
                  [labelOf]="customerLabel"
                  [keyOf]="idOf"
                  [subOf]="customerSub"
                  [value]="customerId()"
                  (valueChange)="pickCustomer($event)"
                  placeholder="Choose a customer"
                />
              </ui-field>

              <ui-field label="Sold by" for="sf-employee">
                <ui-combobox
                  inputId="sf-employee"
                  [options]="state().employees"
                  [labelOf]="employeeLabel"
                  [keyOf]="idOf"
                  [(value)]="employeeId"
                  placeholder="Assign an employee"
                />
              </ui-field>

              <ui-field label="Referred by" for="sf-referred">
                <ui-combobox
                  inputId="sf-referred"
                  [options]="state().referrals"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [(value)]="referredId"
                  placeholder="How did they find us?"
                />
              </ui-field>

              <ui-field label="Remarks" for="sf-remarks">
                <input id="sf-remarks" type="text" class="ctl" [value]="remarks()" (input)="remarks.set($any($event.target).value)" />
              </ui-field>
            </div>
          </ui-card>

          <ui-card heading="Lines" [subheading]="lines().length + (lines().length === 1 ? ' item' : ' items') + ' on this invoice'" icon="box" [padded]="false">
            <ui-button card-actions variant="soft" size="sm" icon="plus" (pressed)="addBlankLine()">Add line</ui-button>
            <div class="border-b border-line bg-surface-2/50 p-3.5">
              <ui-combobox
                [options]="state().items"
                [labelOf]="itemLabel"
                [keyOf]="idOf"
                [subOf]="itemSub"
                [value]="null"
                [action]="true"
                (selected)="addItem($event)"
                ariaLabel="Add an item"
                placeholder="Search the catalogue to add an item…"
                searchPlaceholder="Item name, code or model…"
              />
            </div>

            @if (lines().length) {
              <div class="relative overflow-x-auto">
                <table class="w-full text-left text-sm">
                  <thead>
                    <tr class="border-b border-line bg-surface-2/40">
                      <th [class]="th + ' w-10'"><span aria-hidden="true">No.</span><span class="sr-only">Line number</span></th>
                      <th [class]="th">Item</th>
                      <th [class]="th + ' w-32 text-right'">Rate</th>
                      <th [class]="th + ' w-24 text-right'">Qty</th>
                      <th [class]="th + ' w-36'">Serial</th>
                      <th [class]="th + ' w-28 text-right'">Amount</th>
                      <th class="w-9 px-1 py-2.5"><span class="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of lines(); track line.key; let i = $index) {
                      <tr class="stagger border-b border-line/70 last:border-0" [style.--i]="i">
                        <td class="num px-2 py-2 text-faint">{{ i + 1 }}</td>
                        <td class="min-w-44 px-2 py-2">
                          <ui-combobox
                            [options]="state().items"
                            [labelOf]="itemLabel"
                            [keyOf]="idOf"
                            [subOf]="itemSub"
                            [value]="line.itemId"
                            [compact]="true"
                            [clearable]="false"
                            [ariaLabel]="'Item for line ' + (i + 1)"
                            placeholder="Choose an item"
                            (selected)="patch(line.key, { itemId: $event.id, itemName: $event.name, salesPrice: priceOf($event), manualPrice: false })"
                          />
                        </td>
                        <td class="px-2 py-2">
                          <ui-number-input
                            inputClass="ctl ctl-sm text-right"
                            [value]="line.salesPrice"
                            [ariaLabel]="'Rate for line ' + (i + 1)"
                            (valueChange)="patch(line.key, { salesPrice: $event, manualPrice: true })"
                          />
                          @if (line.itemId !== null && prices().has(line.itemId) && !line.manualPrice) {
                            <span class="mt-1 block text-right">
                              <ui-badge tone="info">Agreed rate</ui-badge>
                            </span>
                          }
                        </td>
                        <td class="px-2 py-2">
                          <ui-number-input
                            [integer]="true"
                            inputClass="ctl ctl-sm text-right"
                            [value]="line.quantity"
                            [ariaLabel]="'Quantity for line ' + (i + 1)"
                            (valueChange)="patch(line.key, { quantity: clamp($event, 0, 99999) })"
                          />
                        </td>
                        <td class="px-2 py-2">
                          <input
                            type="text"
                            class="ctl ctl-sm"
                            placeholder="SN-…"
                            [value]="line.serialNo"
                            [attr.aria-label]="'Serial or lot number for line ' + (i + 1)"
                            (input)="patch(line.key, { serialNo: $any($event.target).value })"
                          />
                        </td>
                        <td class="num px-2 py-2 text-right font-medium text-ink">{{ money(line.salesPrice * line.quantity) }}</td>
                        <td class="px-1 py-2 text-right">
                          <button
                            type="button"
                            class="grid size-7 place-items-center rounded-lg text-faint transition hover:bg-neg-soft hover:text-neg"
                            [attr.aria-label]="'Remove line ' + (i + 1)"
                            (click)="removeLine(line.key)"
                          >
                            <ui-icon name="trash" [size]="15" />
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ui-empty title="No lines yet" message="Pick an item above to start the invoice." icon="box" />
            }
          </ui-card>

          <ui-card heading="Courier" subheading="Only needed for deliveries" icon="truck">
            <div class="grid gap-4 sm:grid-cols-2">
              <ui-field label="Courier partner" for="sf-courier">
                <ui-combobox
                  inputId="sf-courier"
                  [options]="state().couriers"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [(value)]="courierNameId"
                  placeholder="No courier"
                />
              </ui-field>
              <ui-field label="Delivery status" for="sf-courier-state">
                <select id="sf-courier-state" class="ctl" [value]="courierCondition()" (change)="courierCondition.set(+$any($event.target).value)">
                  <option [value]="0">Not a courier sale</option>
                  @for (condition of courierConditions; track condition.value) {
                    <option [value]="condition.value">{{ condition.label }}</option>
                  }
                </select>
              </ui-field>
            </div>
          </ui-card>
        </div>

        <!-- Summary -->
        <div class="xl:sticky xl:top-20 xl:self-start">
          <ui-card heading="Settlement" icon="wallet">
            <div class="space-y-3.5">
              <div class="grid grid-cols-2 gap-3">
                <ui-field label="Discount" for="sf-discount">
                  <ui-number-input inputId="sf-discount" [(value)]="discount" />
                </ui-field>
                <ui-field label="Type" for="sf-discount-type">
                  <select id="sf-discount-type" class="ctl" [value]="discountType()" (change)="discountType.set($any($event.target).value)">
                    <option value="Percent">Percent</option>
                    <option value="Tk">Flat amount (৳)</option>
                  </select>
                </ui-field>
              </div>

              <dl class="space-y-1.5 rounded-xl bg-surface-2/60 p-3.5 text-[13px]">
                <div class="flex justify-between">
                  <dt class="text-muted">Gross</dt>
                  <dd class="num font-medium text-ink">{{ money(gross()) }}</dd>
                </div>
                <div class="flex justify-between">
                  <dt class="text-muted">Discount</dt>
                  <dd class="num font-medium text-neg">− {{ money(discountValue()) }}</dd>
                </div>
                <div class="flex items-baseline justify-between border-t border-line pt-2">
                  <dt class="font-semibold text-ink">Net payable</dt>
                  <dd class="text-[20px] font-semibold text-ink">
                    <span class="mr-0.5 text-[13px] text-faint">৳</span>
                    <ui-count [value]="net()" format="money" [duration]="420" />
                  </dd>
                </div>
              </dl>
              @if (problem()) {
                <p class="text-[12px] font-medium text-warn" role="alert">{{ problem() }}</p>
              }

              <div class="grid grid-cols-2 gap-3">
                <ui-field label="Mode" for="sf-mode">
                  <select id="sf-mode" class="ctl" [value]="paymentMode()" (change)="onMode($any($event.target).value)">
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </ui-field>
                <ui-field label="Account" for="sf-account">
                  <select
                    id="sf-account"
                    class="ctl"
                    [value]="paymentAccountId() ?? ''"
                    (change)="paymentAccountId.set(+$any($event.target).value || null)"
                  >
                    @for (account of accounts(); track account.id) {
                      <option [value]="account.id">{{ account.name }}</option>
                    }
                  </select>
                </ui-field>
              </div>

              <ui-field label="Amount received" for="sf-received" [hint]="dueHint()">
                <div class="flex gap-1.5">
                  <ui-number-input inputId="sf-received" [(value)]="receiveAmount" />
                  <button
                    type="button"
                    class="shrink-0 rounded-xl border border-line bg-surface px-3 text-[12px] font-semibold text-brand-text transition hover:bg-surface-2"
                    (click)="receiveAmount.set(net())"
                  >
                    Full
                  </button>
                </div>
              </ui-field>
            </div>
          </ui-card>
        </div>
      </div>
    </div>
  `,
})
export class SalesFormPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly th = TH;
  protected readonly ghostLink = buttonClass('ghost', 'md');
  protected readonly courierConditions = COURIER_CONDITIONS;
  protected readonly money = money;
  protected readonly clamp = clamp;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly customerLabel = (row: Customer) => row.customerName;
  protected readonly customerSub = (row: Customer) => row.contactNumber;
  protected readonly employeeLabel = (row: Employee) => row.employeeName;
  protected readonly itemLabel = (row: Item) => row.name;
  protected readonly itemSub = (row: Item) => `${row.code} · ${currency(row.salesPrice)}`;

  private readonly editId = Number(this.route.snapshot.queryParamMap.get('id')) || null;
  protected readonly isEdit = this.editId !== null;
  protected readonly state = watch(lookupStore);

  protected readonly loaded = signal(false);
  protected readonly documentNo = signal('');
  protected readonly saving = signal(false);
  /** Set once the API has the document, so leaving afterwards needs no confirmation. */
  private posted = false;
  protected readonly invoiceDate = signal(today());
  protected readonly branchId = signal<Key>(null);
  protected readonly customerId = signal<Key>(null);
  protected readonly employeeId = signal<Key>(null);
  protected readonly referredId = signal<Key>(null);
  protected readonly courierNameId = signal<Key>(null);
  protected readonly courierCondition = signal(0);
  protected readonly remarks = signal('');
  protected readonly discount = signal(0);
  protected readonly discountType = signal<DiscountType>('Percent');
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly receiveAmount = signal(0);
  protected readonly lines = signal<EditableLine[]>([]);

  private readonly priceBook = customerPrices(() => this.customerId());
  protected readonly prices = this.priceBook.book;
  private readonly pricesLoading = this.priceBook.loading;
  /** Set when the user picks a customer, so their rates are applied once they arrive. */
  private repricePending = false;

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );
  /** The API's totals rules (`invoiceTotals`); on this form overpayment is an error, not change. */
  protected readonly totals = computed(() =>
    invoiceTotals(this.lines(), this.discount(), this.discountType(), this.receiveAmount()),
  );
  protected readonly gross = computed(() => this.totals().total);
  protected readonly discountValue = computed(() => this.totals().discountAmount);
  protected readonly net = computed(() => Math.max(0, this.totals().netTotal));
  protected readonly due = computed(() => this.totals().totalDue);
  /** What the API would refuse, shown beside the totals before saving. */
  protected readonly problem = computed(() => {
    const [first] = this.totals().problems;
    return first ? describeInvoiceProblem(first) : '';
  });
  protected readonly dueHint = computed(() =>
    this.due() <= 0.5 ? 'Nothing left outstanding on this invoice.' : `${currency(this.due())} will be added to the customer ledger.`,
  );
  private readonly customer = computed(() => this.state().customers.find((row) => row.id === toId(this.customerId())));
  protected readonly customerHint = computed(() =>
    this.customer()
      ? this.prices().size
        ? `${this.prices().size} agreed rate(s) on file for this customer.`
        : this.pricesLoading()
          ? "Loading this customer's rates…"
          : 'No agreed rates — list prices apply.'
      : 'Required. For counter sales pick your "Walk-in" customer.',
  );

  constructor() {
    void this.initialise(inject(DestroyRef));

    // Once a newly picked customer's rates arrive, reprice every line not set by hand.
    effect(() => {
      const prices = this.prices();
      const loading = this.pricesLoading();
      const items = this.state().items;
      const lines = this.lines();
      if (!this.repricePending || loading) return;
      this.repricePending = false;
      let changed = 0;
      const next = lines.map((line) => {
        const item = items.find((candidate) => candidate.id === line.itemId);
        if (!item || line.manualPrice) return line;
        const rate = priceFor(item, prices);
        if (rate === line.salesPrice) return line;
        changed++;
        return { ...line, salesPrice: rate };
      });
      if (changed) {
        untracked(() => this.lines.set(next));
        toast.info('Lines repriced', `${changed} line(s) now use ${prices.size ? "this customer's agreed" : 'list'} rates.`);
      }
    });
  }

  private async initialise(destroyRef: DestroyRef): Promise<void> {
    let live = true;
    destroyRef.onDestroy(() => (live = false));
    // The invoice is fetched alongside the pick lists rather than after them.
    const pending = this.editId
      ? posApi.sales.byId(this.editId).then(
          (invoice) => ({ invoice }),
          (error: unknown) => ({ error }),
        )
      : null;
    await lookups.ensure();
    const { branches, cashAccounts } = lookups.get();
    if (!live) return;
    this.branchId.update((current) => current ?? branches[0]?.id ?? null);
    this.paymentAccountId.update((current) => current ?? cashAccounts[0]?.id ?? null);
    if (!pending) return this.loaded.set(true);

    try {
      const result = await pending;
      if ('error' in result) throw result.error;
      const { invoice } = result;
      if (!live) return;
      this.documentNo.set(invoice.invoiceNo);
      this.invoiceDate.set(invoice.invoiceDate?.slice(0, 10) ?? today());
      this.branchId.set(invoice.branchId);
      this.customerId.set(invoice.customerId);
      this.employeeId.set(invoice.byEmployeeId);
      this.referredId.set(invoice.byReferredId);
      this.courierNameId.set(invoice.courierNameId);
      this.courierCondition.set(invoice.courierCondition ?? 0);
      this.remarks.set(invoice.remarks ?? '');
      this.discount.set(invoice.discount ?? 0);
      this.discountType.set(invoice.discountType === 'Percent' ? 'Percent' : 'Tk');
      this.paymentMode.set(invoice.paymentMode ?? 'Cash');
      this.paymentAccountId.set(invoice.paymentAccountId ?? null);
      this.receiveAmount.set(invoice.receiveAmount ?? 0);
      // Rates on a posted invoice are what was charged; keep them as they are.
      this.lines.set(
        invoice.details.map((line) => ({
          key: nextKey(),
          itemId: line.itemId,
          itemName: line.itemName ?? '',
          salesPrice: line.salesPrice,
          quantity: line.quantity,
          serialNo: line.serialNo ?? '',
          manualPrice: true,
        })),
      );
      this.loaded.set(true);
    } catch {
      void this.router.navigateByUrl('/sales/invoices', { replaceUrl: true });
    }
  }

  protected priceOf(item: Item): number {
    return priceFor(item, this.prices());
  }

  protected pickCustomer(value: Key): void {
    this.repricePending = true;
    this.customerId.set(value);
  }

  protected onMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected patch(key: string, changes: Partial<EditableLine>): void {
    this.lines.update((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  protected removeLine(key: string): void {
    this.lines.update((current) => current.filter((candidate) => candidate.key !== key));
  }

  protected addBlankLine(): void {
    this.lines.update((current) => [
      ...current,
      { key: nextKey(), itemId: null, itemName: '', salesPrice: 0, quantity: 1, serialNo: '', manualPrice: false },
    ]);
  }

  protected addItem(item: Item): void {
    const existing = this.lines().find((line) => line.itemId === item.id);
    if (existing) return this.patch(existing.key, { quantity: existing.quantity + 1 });
    const rate = this.priceOf(item);
    const net = this.net();
    this.lines.update((current) => [
      ...current,
      { key: nextKey(), itemId: item.id, itemName: item.name, salesPrice: rate, quantity: 1, serialNo: '', manualPrice: false },
    ]);
    this.receiveAmount.set(round2(net + rate));
  }

  /** Prints what is on the form — a proforma while a draft, the invoice once it has a number. */
  protected printPdf(): void {
    const state = this.state();
    const customer = this.customer();
    const branch = state.branches.find((row) => row.id === toId(this.branchId()));
    const employee = state.employees.find((row) => row.id === toId(this.employeeId()));
    const number = this.documentNo() || 'DRAFT';
    const lines = this.lines();
    const { lineTotals } = this.totals();
    const discountType = this.discountType();
    print.document({
      title: this.isEdit ? 'Sales invoice' : 'Proforma invoice',
      documentNo: number,
      status: this.isEdit ? (this.due() > 0.5 ? 'Due' : 'Paid') : 'Not yet posted',
      filename: `invoice-${number}`,
      meta: [
        { label: 'Date', value: prettyDate(this.invoiceDate()) },
        { label: 'Branch', value: branch?.name ?? '—' },
        { label: 'Sold by', value: employee?.employeeName ?? '—' },
        { label: 'Payment', value: this.paymentMode() },
      ],
      parties: [
        { heading: 'Billed to', lines: [customer?.customerName ?? 'Walk-in customer', customer?.contactNumber, customer?.address] },
        { heading: 'Notes', lines: [this.remarks()] },
      ],
      section: {
        columns: [
          { key: 'Item', align: 'left' },
          { key: 'Serial', align: 'left' },
          { key: 'Qty', align: 'right' },
          { key: 'Rate', align: 'right' },
          { key: 'Amount', align: 'right' },
        ],
        rows: lines.map((line, index) => ({
          Item: line.itemName,
          Serial: line.serialNo,
          Qty: line.quantity,
          Rate: line.salesPrice,
          Amount: lineTotals[index],
        })),
        totals: { Qty: lines.reduce((total, line) => total + line.quantity, 0), Amount: this.gross() },
      },
      totals: [
        { label: 'Gross', value: currency(this.gross()) },
        {
          label: `Discount${discountType === 'Percent' ? ` (${this.discount()}%)` : ''}`,
          value: `− ${currency(this.discountValue())}`,
        },
        { label: 'Net payable', value: currency(this.net()), strong: true },
        { label: 'Received', value: currency(this.receiveAmount()) },
        { label: 'Due', value: currency(this.due()) },
      ],
      amountInWords: amountInWords(this.net()),
      note: this.isEdit ? this.remarks() || undefined : 'This is not a tax invoice — the sale has not been posted yet.',
      signatures: ['Received by', 'Authorised signature'],
    });
  }

  /** A new document with lines that has not been posted (see `confirmLeave`). Edits keep the saved original. */
  hasUnsavedWork(): boolean {
    return !this.isEdit && !this.posted && this.lines().length > 0;
  }

  protected async save(): Promise<void> {
    const details = this.lines().filter((line) => line.itemId && line.quantity > 0);
    if (!details.length) {
      toast.warn('Nothing to post', 'Add at least one line with a quantity.');
      return;
    }
    // Checked on the lines actually sent, so a blank row can't hide a problem.
    const totals = invoiceTotals(details, this.discount(), this.discountType(), this.receiveAmount());
    if (totals.problems.length) {
      toast.warn('Check the invoice', describeInvoiceProblem(totals.problems[0]));
      return;
    }
    if (toId(this.customerId()) === null) {
      toast.warn(CUSTOMER_REQUIRED.title, CUSTOMER_REQUIRED.message);
      document.getElementById('sf-customer')?.focus();
      return;
    }
    this.saving.set(true);
    const payload: Partial<SalesEntry> = {
      invoiceDate: this.invoiceDate(),
      branchId: toId(this.branchId()),
      customerId: toId(this.customerId()),
      byEmployeeId: toId(this.employeeId()),
      byReferredId: toId(this.referredId()),
      courierNameId: toId(this.courierNameId()),
      courierCondition: this.courierCondition(),
      details: details.map((line) => ({
        itemId: line.itemId,
        salesPrice: line.salesPrice,
        quantity: line.quantity,
        serialNo: line.serialNo,
      })),
      discount: this.discount(),
      discountType: this.discountType(),
      receiveAmount: totals.received,
      paymentMode: this.paymentMode(),
      paymentAccountId: this.paymentAccountId(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    try {
      const saved = this.editId ? await posApi.sales.update(this.editId, payload) : await posApi.sales.create(payload);
      toast.success(this.editId ? 'Invoice updated' : 'Invoice posted', `${saved.invoiceNo} · ${currency(saved.netAmount)}`);
      this.posted = true;
      void this.router.navigateByUrl('/sales/invoices');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }
}
