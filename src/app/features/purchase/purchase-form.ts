import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { amountInWords, clamp, currency, money, prettyDate, round2, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Item, NamedEntity, PaymentMode, PurchaseEntry, Supplier } from '@/lib/models';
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
import { UiCard, UiEmpty, UiField, UiPageHeader } from '@/ui/primitives';

interface PurchaseLine {
  key: string;
  itemId: number | null;
  itemName: string;
  purchasePrice: number;
  salesPrice: number;
  quantity: number;
}

type Key = number | string | null;

let lineSeed = 0;
const nextKey = () => `pl-${lineSeed++}`;
const toId = (value: Key) => (value === null || value === '' ? null : Number(value));

const TH = 'px-1.5 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase';

@Component({
  selector: 'app-purchase-form',
  imports: [RouterLink, UiButton, UiCombobox, UiCount, UiIcon, UiNumberInput, UiCard, UiEmpty, UiField, UiPageHeader],
  template: `
    <div class="space-y-4">
      <ui-page-header
        icon="truck"
        [title]="isEdit ? 'Edit purchase ' + documentNo() : 'New purchase entry'"
        subtitle="Receiving stock raises the supplier balance and updates item costs."
      >
        <a [class]="ghostLink" routerLink="/purchase/entries">Cancel</a>
        <ui-button variant="outline" icon="printer" [disabled]="!lines().length" (pressed)="printPdf()">Print / PDF</ui-button>
        <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!lines().length || !loaded()" (pressed)="save()">
          {{ isEdit ? 'Save entry' : 'Post entry' }}
        </ui-button>
      </ui-page-header>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="space-y-4">
          <ui-card heading="Goods receipt" icon="file">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <ui-field label="Receipt date" for="pf-date" [required]="true">
                <input id="pf-date" type="date" class="ctl" [value]="receiptDate()" (input)="receiptDate.set($any($event.target).value)" />
              </ui-field>
              <ui-field label="Supplier reference" for="pf-receipt" hint="The number printed on their invoice.">
                <input id="pf-receipt" type="text" class="ctl" [value]="receiptNo()" (input)="receiptNo.set($any($event.target).value)" />
              </ui-field>
              <ui-field label="Branch" for="pf-branch" [required]="true">
                <ui-combobox
                  inputId="pf-branch"
                  [options]="state().branches"
                  [labelOf]="nameOf"
                  [keyOf]="idOf"
                  [(value)]="branchId"
                  placeholder="Receiving branch"
                />
              </ui-field>
              <ui-field label="Supplier" for="pf-supplier" [required]="true">
                <ui-combobox
                  inputId="pf-supplier"
                  [options]="state().suppliers"
                  [labelOf]="supplierLabel"
                  [keyOf]="idOf"
                  [subOf]="supplierSub"
                  [(value)]="supplierId"
                  placeholder="Who supplied these goods?"
                />
              </ui-field>
              <ui-field label="Remarks" for="pf-remarks" class="sm:col-span-2">
                <input id="pf-remarks" type="text" class="ctl" [value]="remarks()" (input)="remarks.set($any($event.target).value)" />
              </ui-field>
            </div>
          </ui-card>

          <ui-card heading="Lines" [subheading]="lines().length + (lines().length === 1 ? ' item' : ' items') + ' received'" icon="box" [padded]="false">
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
              />
            </div>

            @if (lines().length) {
              <div class="relative overflow-x-auto">
                <table class="w-full text-left text-sm">
                  <thead>
                    <tr class="border-b border-line bg-surface-2/40">
                      <th [class]="th + ' w-10'"><span aria-hidden="true">No.</span><span class="sr-only">Line number</span></th>
                      <th [class]="th">Item</th>
                      <th [class]="th + ' w-28 text-right'">Cost</th>
                      <th [class]="th + ' w-28 text-right'">New sale price</th>
                      <th [class]="th + ' w-24 text-right'">Qty</th>
                      <th [class]="th + ' w-28 text-right'">Amount</th>
                      <th class="w-9 px-1 py-2.5"><span class="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of lines(); track line.key; let i = $index) {
                      <tr class="stagger border-b border-line/70 last:border-0" [style.--i]="i">
                        <td class="num px-1.5 py-2 text-faint">{{ i + 1 }}</td>
                        <td class="min-w-40 px-1.5 py-2">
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
                            (selected)="
                              patch(line.key, {
                                itemId: $event.id,
                                itemName: $event.name,
                                purchasePrice: $event.purchasePrice,
                                salesPrice: $event.salesPrice,
                              })
                            "
                          />
                        </td>
                        <td class="px-1.5 py-2">
                          <ui-number-input
                            inputClass="ctl ctl-sm text-right"
                            [value]="line.purchasePrice"
                            [ariaLabel]="'Cost for line ' + (i + 1)"
                            (valueChange)="patch(line.key, { purchasePrice: $event })"
                          />
                        </td>
                        <td class="px-1.5 py-2">
                          <ui-number-input
                            inputClass="ctl ctl-sm text-right"
                            [value]="line.salesPrice"
                            [ariaLabel]="'Sale price for line ' + (i + 1)"
                            (valueChange)="patch(line.key, { salesPrice: $event })"
                          />
                        </td>
                        <td class="px-1.5 py-2">
                          <ui-number-input
                            [integer]="true"
                            inputClass="ctl ctl-sm text-right"
                            [value]="line.quantity"
                            [ariaLabel]="'Quantity for line ' + (i + 1)"
                            (valueChange)="patch(line.key, { quantity: clamp($event, 0, 99999) })"
                          />
                        </td>
                        <td class="num px-1.5 py-2 text-right font-medium text-ink">{{ money(line.purchasePrice * line.quantity) }}</td>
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
              <ui-empty title="No lines yet" message="Pick an item above to start the receipt." icon="box" />
            }
          </ui-card>
        </div>

        <div class="xl:sticky xl:top-20 xl:self-start">
          <ui-card heading="Settlement" icon="wallet">
            <div class="space-y-3.5">
              <ui-field label="Discount" for="pf-discount" hint="A flat amount off the whole receipt.">
                <ui-number-input inputId="pf-discount" [(value)]="discount" />
              </ui-field>

              <dl class="space-y-1.5 rounded-xl bg-surface-2/60 p-3.5 text-[13px]">
                <div class="flex justify-between">
                  <dt class="text-muted">Gross</dt>
                  <dd class="num font-medium text-ink">{{ money(gross()) }}</dd>
                </div>
                <div class="flex justify-between">
                  <dt class="text-muted">Discount</dt>
                  <dd class="num font-medium text-neg">− {{ money(discount()) }}</dd>
                </div>
                <div class="flex items-baseline justify-between border-t border-line pt-2">
                  <dt class="font-semibold text-ink">Net payable</dt>
                  <dd class="text-[20px] font-semibold text-ink">
                    <span class="mr-0.5 text-[13px] text-faint">৳</span>
                    <ui-count [value]="net()" format="money" [duration]="420" />
                  </dd>
                </div>
              </dl>

              <div class="grid grid-cols-2 gap-3">
                <ui-field label="Mode" for="pf-mode">
                  <select id="pf-mode" class="ctl" [value]="paymentMode()" (change)="onMode($any($event.target).value)">
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </ui-field>
                <ui-field label="Account" for="pf-account">
                  <select
                    id="pf-account"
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

              <ui-field label="Paid now" for="pf-paid" [hint]="dueHint()">
                <div class="flex gap-1.5">
                  <ui-number-input inputId="pf-paid" [(value)]="cashPayment" />
                  <button
                    type="button"
                    class="shrink-0 rounded-xl border border-line bg-surface px-3 text-[12px] font-semibold text-brand-text transition hover:bg-surface-2"
                    (click)="cashPayment.set(net())"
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
export class PurchaseFormPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly th = TH;
  protected readonly ghostLink = buttonClass('ghost', 'md');
  protected readonly money = money;
  protected readonly clamp = clamp;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly supplierLabel = (row: Supplier) => row.supplierName;
  protected readonly supplierSub = (row: Supplier) => row.mobileNumber;
  protected readonly itemLabel = (row: Item) => row.name;
  protected readonly itemSub = (row: Item) => `${row.code} · cost ${currency(row.purchasePrice)}`;

  private readonly editId = Number(this.route.snapshot.queryParamMap.get('id')) || null;
  protected readonly isEdit = this.editId !== null;
  protected readonly state = watch(lookupStore);

  protected readonly loaded = signal(false);
  protected readonly documentNo = signal('');
  protected readonly saving = signal(false);
  /** Set once the API has the document, so leaving afterwards needs no confirmation. */
  private posted = false;
  protected readonly receiptDate = signal(today());
  protected readonly receiptNo = signal('');
  protected readonly branchId = signal<Key>(null);
  protected readonly supplierId = signal<Key>(null);
  protected readonly remarks = signal('');
  protected readonly discount = signal(0);
  protected readonly paymentMode = signal<PaymentMode>('Cash');
  protected readonly paymentAccountId = signal<number | null>(null);
  protected readonly cashPayment = signal(0);
  protected readonly lines = signal<PurchaseLine[]>([]);

  protected readonly accounts = computed(() =>
    this.paymentMode() === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts,
  );
  protected readonly gross = computed(() =>
    round2(this.lines().reduce((total, line) => total + line.purchasePrice * line.quantity, 0)),
  );
  protected readonly net = computed(() => round2(Math.max(0, this.gross() - this.discount())));
  protected readonly payable = computed(() => round2(this.net() - this.cashPayment()));
  protected readonly dueHint = computed(() =>
    this.payable() <= 0.5 ? 'This receipt will be fully settled.' : `${currency(this.payable())} stays on the supplier ledger.`,
  );

  constructor() {
    void this.initialise(inject(DestroyRef));
  }

  private async initialise(destroyRef: DestroyRef): Promise<void> {
    let live = true;
    destroyRef.onDestroy(() => (live = false));
    // The entry is fetched alongside the pick lists rather than after them.
    const pending = this.editId
      ? posApi.purchases.byId(this.editId).then(
          (entry) => ({ entry }),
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
      const { entry } = result;
      if (!live) return;
      this.documentNo.set(entry.invoiceNo);
      this.receiptDate.set(entry.receiptDate?.slice(0, 10) ?? today());
      this.receiptNo.set(entry.receiptNo ?? '');
      this.branchId.set(entry.branchId);
      this.supplierId.set(entry.supplierId);
      this.remarks.set(entry.remarks ?? '');
      this.discount.set(entry.discount ?? 0);
      this.paymentMode.set(entry.paymentMode ?? 'Cash');
      this.paymentAccountId.set(entry.paymentAccountId ?? null);
      this.cashPayment.set(entry.cashPayment ?? 0);
      this.lines.set(
        entry.details.map((line) => ({
          key: nextKey(),
          itemId: line.itemId,
          itemName: line.itemName ?? '',
          purchasePrice: line.purchasePrice,
          salesPrice: line.salesPrice ?? 0,
          quantity: line.quantity,
        })),
      );
      this.loaded.set(true);
    } catch {
      void this.router.navigateByUrl('/purchase/entries', { replaceUrl: true });
    }
  }

  protected onMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    this.paymentAccountId.set((mode === 'Cash' ? this.state().cashAccounts : this.state().bankAccounts)[0]?.id ?? null);
  }

  protected patch(key: string, changes: Partial<PurchaseLine>): void {
    this.lines.update((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  protected removeLine(key: string): void {
    this.lines.update((current) => current.filter((candidate) => candidate.key !== key));
  }

  protected addBlankLine(): void {
    this.lines.update((current) => [
      ...current,
      { key: nextKey(), itemId: null, itemName: '', purchasePrice: 0, salesPrice: 0, quantity: 1 },
    ]);
  }

  protected addItem(item: Item): void {
    const existing = this.lines().find((line) => line.itemId === item.id);
    if (existing) return this.patch(existing.key, { quantity: existing.quantity + 1 });
    this.lines.update((current) => [
      ...current,
      {
        key: nextKey(),
        itemId: item.id,
        itemName: item.name,
        purchasePrice: item.purchasePrice,
        salesPrice: item.salesPrice,
        quantity: 1,
      },
    ]);
  }

  /** A goods received note while a draft, the posted entry once it has a number. */
  protected printPdf(): void {
    const state = this.state();
    const supplier = state.suppliers.find((row) => row.id === toId(this.supplierId()));
    const branch = state.branches.find((row) => row.id === toId(this.branchId()));
    const number = this.documentNo() || 'DRAFT';
    const lines = this.lines();
    print.document({
      title: this.isEdit ? 'Purchase entry' : 'Goods received note',
      documentNo: number,
      status: this.isEdit ? (this.payable() > 0.5 ? 'Payable' : 'Settled') : 'Not yet posted',
      filename: `purchase-${number}`,
      meta: [
        { label: 'Received', value: prettyDate(this.receiptDate()) },
        { label: 'Branch', value: branch?.name ?? '—' },
        { label: 'Supplier reference', value: this.receiptNo() || '—' },
        { label: 'Payment', value: this.paymentMode() },
      ],
      parties: [
        { heading: 'Supplier', lines: [supplier?.supplierName ?? '—', supplier?.mobileNumber] },
        { heading: 'Notes', lines: [this.remarks()] },
      ],
      section: {
        columns: [
          { key: 'Item', align: 'left' },
          { key: 'Qty', align: 'right' },
          { key: 'Cost', align: 'right' },
          { key: 'Sales price', align: 'right' },
          { key: 'Amount', align: 'right' },
        ],
        rows: lines.map((line) => ({
          Item: line.itemName,
          Qty: line.quantity,
          Cost: line.purchasePrice,
          'Sales price': line.salesPrice,
          Amount: round2(line.purchasePrice * line.quantity),
        })),
        totals: { Qty: lines.reduce((total, line) => total + line.quantity, 0), Amount: this.gross() },
      },
      totals: [
        { label: 'Gross', value: currency(this.gross()) },
        { label: 'Discount', value: `− ${currency(this.discount())}` },
        { label: 'Net', value: currency(this.net()), strong: true },
        { label: `Paid (${this.paymentMode()})`, value: currency(this.cashPayment()) },
        { label: 'Payable', value: currency(this.payable()) },
      ],
      amountInWords: amountInWords(this.net()),
      note: this.isEdit ? this.remarks() || undefined : 'Draft — this receipt has not been posted to stock yet.',
      signatures: ['Store keeper', 'Authorised signature'],
    });
  }

  /** A new document with lines that has not been posted (see `confirmLeave`). Edits keep the saved original. */
  hasUnsavedWork(): boolean {
    return !this.isEdit && !this.posted && this.lines().length > 0;
  }

  protected async save(): Promise<void> {
    const details = this.lines().filter((line) => line.itemId && line.quantity > 0);
    if (!details.length) return void toast.warn('Nothing to post', 'Add at least one line with a quantity.');
    if (!this.supplierId()) return void toast.warn('Supplier required', 'Choose the supplier this receipt belongs to.');
    this.saving.set(true);
    const payload: Partial<PurchaseEntry> = {
      receiptDate: this.receiptDate(),
      receiptNo: this.receiptNo(),
      branchId: toId(this.branchId()),
      supplierId: toId(this.supplierId()),
      // The API copies a line's salesPrice onto the item master "when sent", so a
      // blank (0) price must not be sent: it would wipe the item's list price.
      details: details.map((line) => ({
        itemId: line.itemId,
        purchasePrice: line.purchasePrice,
        ...(line.salesPrice > 0 ? { salesPrice: line.salesPrice } : {}),
        quantity: line.quantity,
      })),
      discount: this.discount(),
      cashPayment: this.cashPayment(),
      paymentMode: this.paymentMode(),
      paymentAccountId: this.paymentAccountId(),
      remarks: this.remarks(),
      postBy: currentUserName(),
    };
    try {
      const saved = this.editId ? await posApi.purchases.update(this.editId, payload) : await posApi.purchases.create(payload);
      toast.success(this.editId ? 'Purchase updated' : 'Purchase posted', `${saved.invoiceNo} · ${currency(saved.netAmount)}`);
      this.posted = true;
      void this.router.navigateByUrl('/purchase/entries');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }
}
