import { openFromRoute, urlParam } from '../../shared/route-search';
import { Component, computed, effect, signal, untracked } from '@angular/core';
import { UiCan } from '../../shared/directives/can';
import { RouterLink } from '@angular/router';
import { confirm } from '@/lib/confirm';
import { addDays, currency, dateRange, downloadCsv, money, prettyDate, sum, today } from '@/lib/format';
import type { SalesEntry } from '@/lib/models';
import { hasSuperAdminClaim } from '@/lib/session';
import { posApi, salesWithSettlements } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton, buttonClass } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiPageHeader, UiTile } from '@/ui/primitives';
import { UiTable, type Column } from '@/ui/table';
import { courierLabel, courierTone, discountValue, printInvoice } from './sales-print';

type Status = 'all' | 'due' | 'settled';

const STATUS_LABEL: Record<Status, string> = {
  all: 'All invoices',
  due: 'Carrying a due',
  settled: 'Fully settled',
};

const COLUMNS: Column<SalesEntry>[] = [
  { key: 'invoiceNo', header: 'Invoice', value: (row) => row.invoiceNo, kind: 'mono', width: '130px' },
  { key: 'invoiceDate', header: 'Date', value: (row) => row.invoiceDate, kind: 'date', width: '120px' },
  {
    key: 'customerName',
    header: 'Customer',
    value: (row) => row.customerName ?? 'Walk-in',
    kind: 'strong',
    sub: (row) => `${row.details.length} ${row.details.length === 1 ? 'line' : 'lines'} · ${row.branchName ?? ''}`,
  },
  {
    key: 'courier',
    header: 'Courier',
    value: (row) => courierLabel(row),
    kind: 'badge',
    tone: (row) => courierTone(row),
    hideOnMobile: true,
  },
  { key: 'netAmount', header: 'Net', value: (row) => row.netAmount ?? 0, kind: 'money', align: 'right' },
  {
    key: 'receiveAmount',
    header: 'Received',
    value: (row) => row.receiveAmount,
    kind: 'money',
    align: 'right',
    hideOnMobile: true,
  },
  { key: 'dueAmount', header: 'Due', value: (row) => row.dueAmount ?? 0, kind: 'money', align: 'right' },
];

const TH = 'px-3 py-2 text-[11px] font-semibold tracking-wider text-faint uppercase';

/** The editor takes the invoice id as a query parameter, as the static Next.js export did. */
export const EDIT_INVOICE_PATH = '/sales/invoices/edit';

@Component({
  selector: 'app-sales-list',
  imports: [RouterLink, UiCan, UiButton, UiFilterBar, UiIcon, UiModal, UiPageHeader, UiTile, UiTable],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="receipt" title="Sales invoices" subtitle="Every counter and courier sale raised from this workspace.">
        <a *uiCan="'create'" [class]="outlineLink" routerLink="/pos">
          <ui-icon name="zap" [size]="16" />
          Terminal
        </a>
        <a *uiCan="'create'" [class]="primaryLink" routerLink="/sales/invoices/new">
          <ui-icon name="plus" [size]="16" />
          New invoice
        </a>
      </ui-page-header>

      @if (ownRecordsOnly) {
        <p class="flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted" role="note">
          <ui-icon name="info" [size]="15" class="mt-0.5 shrink-0 text-info" />
          <span>This list shows only the invoices you created; the server limits it for your account. Reports and the dashboard cover the whole company.</span>
        </p>
      }

      <div class="grid gap-3 sm:grid-cols-4">
        @for (tile of tiles(); track tile.label; let index = $index) {
          <ui-tile [label]="tile.label" [value]="tile.value" [index]="index" />
        }
      </div>

      <ui-filter-bar
        [(search)]="search"
        [(from)]="from"
        [(to)]="to"
        [dates]="true"
        searchLabel="Find an invoice"
        placeholder="Invoice number, customer, remarks…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printPdf()"
      >
        <div class="w-40">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="sales-status">Settlement</label>
          <select id="sales-status" class="ctl" [value]="status()" (change)="status.set($any($event.target).value)">
            <option value="all">All invoices</option>
            <option value="due">Carrying a due</option>
            <option value="settled">Fully settled</option>
          </select>
        </div>
      </ui-filter-bar>

      <ui-table
        [rows]="filtered()"
        [columns]="columns"
        [loading]="store.loading()"
        [error]="store.error()"
        [clickable]="true"
        (rowClick)="selected.set($event)"
        emptyTitle="No invoices in this window"
        emptyMessage="Widen the date range, or raise a new invoice."
        [actions]="actions"
      />
      <ng-template #actions let-row>
        <div class="flex justify-end gap-1">
          <ui-button variant="ghost" size="icon" icon="eye" ariaLabel="View invoice" (pressed)="selected.set(row)" />
          <ui-button variant="ghost" size="icon" icon="printer" ariaLabel="Print invoice" (pressed)="printInvoice(row)" />
          <a *uiCan="'edit'" [class]="iconLink" [routerLink]="editPath" [queryParams]="{ id: row.id }" aria-label="Edit invoice">
            <ui-icon name="edit" [size]="16" />
          </a>
          <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete invoice" (pressed)="remove(row)" />
        </div>
      </ng-template>

      <ui-modal
        [open]="!!selected()"
        (dismissed)="selected.set(null)"
        variant="drawer"
        size="md"
        [heading]="selected()?.invoiceNo ?? 'Invoice'"
        [subheading]="selected()?.customerName ?? ''"
      >
        @if (selected(); as invoice) {
          <div class="space-y-5">
            <dl class="grid grid-cols-2 gap-3 text-[13px]">
              @for (field of detailFields(invoice); track field.label) {
                <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
                  <dt class="text-[11.5px] text-muted">{{ field.label }}</dt>
                  <dd class="mt-0.5 font-medium text-ink">{{ field.value }}</dd>
                </div>
              }
            </dl>

            <div>
              <h3 class="mb-2 text-[13px] font-semibold text-ink">Lines</h3>
              <div class="overflow-hidden rounded-xl border border-line">
                <table class="w-full text-left text-[13px]">
                  <thead class="bg-surface-2">
                    <tr>
                      <th [class]="th">Item</th>
                      <th [class]="th + ' text-right'">Qty</th>
                      <th [class]="th + ' text-right'">Rate</th>
                      <th [class]="th + ' text-right'">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of invoice.details; track $index) {
                      <tr class="border-t border-line">
                        <td class="px-3 py-2">
                          <p class="font-medium text-ink">{{ line.itemName }}</p>
                          @if (line.serialNo) {
                            <p class="font-mono text-[11.5px] text-faint">{{ line.serialNo }}</p>
                          }
                        </td>
                        <td class="num px-3 py-2 text-right">{{ line.quantity }}</td>
                        <td class="num px-3 py-2 text-right">{{ money(line.salesPrice) }}</td>
                        <td class="num px-3 py-2 text-right font-medium">{{ money(line.salesPrice * line.quantity) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>

            <dl class="space-y-1.5 rounded-xl bg-surface-2/60 p-3.5 text-[13px]">
              <div class="flex justify-between">
                <dt class="text-muted">Gross</dt>
                <dd class="num font-medium">{{ money(invoice.grossAmount) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Discount ({{ invoice.discountType === 'Percent' ? invoice.discount + '%' : 'flat' }})</dt>
                <dd class="num font-medium text-neg">− {{ money(discountValue(invoice)) }}</dd>
              </div>
              <div class="flex justify-between border-t border-line pt-2">
                <dt class="font-semibold text-ink">Net</dt>
                <dd class="num font-semibold text-ink">{{ currency(invoice.netAmount) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Received ({{ invoice.paymentMode }})</dt>
                <dd class="num font-medium text-pos">{{ money(invoice.receiveAmount) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">Due</dt>
                <dd [class]="'num font-semibold ' + ((invoice.dueAmount ?? 0) > 0.5 ? 'text-warn' : 'text-pos')">
                  {{ money(invoice.dueAmount) }}
                </dd>
              </div>
            </dl>
          </div>
        }
        @if (selected(); as invoice) {
          <div modal-footer class="contents">
            <ui-button variant="ghost" (pressed)="selected.set(null)">Close</ui-button>
            <ui-button variant="outline" icon="printer" (pressed)="printInvoice(invoice)">Print / PDF</ui-button>
            <a *uiCan="'edit'" [class]="primaryLink" [routerLink]="editPath" [queryParams]="{ id: invoice.id }">
              <ui-icon name="edit" [size]="16" />
              Edit invoice
            </a>
          </div>
        }
      </ui-modal>
    </div>
  `,
})
export class SalesListPage {
  /** The API limits `SalesEntry/Search` to the caller's own invoices unless they are a super admin (KNOWN_ISSUES B3). */
  protected readonly ownRecordsOnly = !hasSuperAdminClaim();
  protected readonly columns = COLUMNS;
  protected readonly th = TH;
  protected readonly editPath = EDIT_INVOICE_PATH;
  protected readonly outlineLink = buttonClass('outline', 'md');
  protected readonly primaryLink = buttonClass('primary', 'md');
  protected readonly iconLink = buttonClass('ghost', 'icon');
  protected readonly money = money;
  protected readonly currency = currency;
  protected readonly discountValue = discountValue;
  protected readonly printInvoice = printInvoice;

  protected readonly store = new ListStore<SalesEntry>((filter) => salesWithSettlements(filter));
  protected readonly search = signal('');
  protected readonly from = signal(addDays(today(), -30));
  protected readonly to = signal(today());
  protected readonly status = signal<Status>('all');
  /** Filters live in the address (`?q=&from=&to=`…), and `?open=` acts on one document, e.g. from Ctrl+K. */
  private readonly linked = openFromRoute({
    search: this.search,
    from: this.from,
    to: this.to,
    extra: [urlParam('status', this.status, ['all', 'due', 'settled'])],
    rows: this.store.rows,
    numberOf: (row) => row.invoiceNo,
    view: (row) => this.selected.set(row),
    print: (row) => this.printInvoice(row),
  });
  protected readonly selected = signal<SalesEntry | null>(null);

  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const status = this.status();
    return this.store.rows().filter((row) => {
      const hit = !needle || `${row.invoiceNo} ${row.customerName} ${row.remarks} ${row.employeeName}`.toLowerCase().includes(needle);
      const due = (row.dueAmount ?? 0) > 0.5;
      return hit && (status === 'all' || (status === 'due' ? due : !due));
    });
  });

  protected readonly tiles = computed(() => {
    const filtered = this.filtered();
    return [
      { label: 'Invoices', value: String(filtered.length) },
      { label: 'Net sales', value: currency(sum(filtered, (row) => row.netAmount ?? 0)) },
      { label: 'Received', value: currency(sum(filtered, (row) => row.receiveAmount)) },
      { label: 'Outstanding', value: currency(sum(filtered, (row) => row.dueAmount ?? 0)) },
    ];
  });

  constructor() {
    effect(() => {
      this.from();
      this.to();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    void this.store.load({ fromDate: this.from(), toDate: this.to() });
  }

  protected async remove(row: SalesEntry): Promise<void> {
    if (!(await confirm.askDelete(`invoice ${row.invoiceNo}`))) return;
    try {
      await posApi.sales.remove(row.id);
      this.store.removeWhere((candidate) => candidate.id === row.id);
      toast.success('Invoice deleted', `${row.invoiceNo} was removed and stock was released.`);
    } catch {
      /* surfaced by the transport */
    }
  }

  /** One row shape, shared by the CSV export and the printed report. */
  private reportRows() {
    return this.filtered().map((row) => ({
      Invoice: row.invoiceNo,
      Date: row.invoiceDate,
      Customer: row.customerName,
      Branch: row.branchName,
      Lines: row.details.length,
      Gross: row.grossAmount,
      Discount: discountValue(row),
      Net: row.netAmount,
      Received: row.receiveAmount,
      Due: row.dueAmount,
      Courier: courierLabel(row),
    }));
  }

  protected exportCsv(): void {
    downloadCsv('sales-invoices', this.reportRows());
  }

  protected printPdf(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Sales invoices',
      subtitle: dateRange(this.from(), this.to()),
      filename: 'sales-invoices',
      landscape: true,
      filters: [
        { label: 'Settlement', value: STATUS_LABEL[this.status()] },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: this.tiles(),
      sections: [
        {
          rows: this.reportRows(),
          totals: {
            Lines: sum(filtered, (row) => row.details.length),
            Gross: sum(filtered, (row) => row.grossAmount ?? 0),
            Discount: sum(filtered, (row) => discountValue(row)),
            Net: sum(filtered, (row) => row.netAmount ?? 0),
            Received: sum(filtered, (row) => row.receiveAmount),
            Due: sum(filtered, (row) => row.dueAmount ?? 0),
          },
          emptyMessage: 'No invoices in this window.',
        },
      ],
    });
  }

  protected detailFields(invoice: SalesEntry) {
    return [
      { label: 'Date', value: prettyDate(invoice.invoiceDate) },
      { label: 'Branch', value: invoice.branchName ?? '—' },
      { label: 'Sold by', value: invoice.employeeName || '—' },
      { label: 'Referred by', value: invoice.referredName || '—' },
      { label: 'Courier', value: [courierLabel(invoice), invoice.courierName].filter(Boolean).join(' · ') },
      { label: 'Remarks', value: invoice.remarks || '—' },
    ];
  }
}
