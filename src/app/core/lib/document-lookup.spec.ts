import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { documentKind, documentLink, DocumentLookupError, findDocument, summarizeDocument } from './document-lookup';

afterEach(() => vi.restoreAllMocks());

describe('documentKind', () => {
  it.each([
    ['BLI26110001', 'Sales invoice', 'SalesEntry', 'ByInvoiceNo'],
    [' bli26110001 ', 'Sales invoice', 'SalesEntry', 'ByInvoiceNo'],
    ['SR26110001', 'Sales return', 'SalesReturn', 'ByReturnNo'],
    ['PI26110001', 'Purchase entry', 'PurchaseEntry', 'ByInvoiceNo'],
    ['PR26110001', 'Purchase return', 'PurchaseReturn', 'ByReturnNo'],
    ['ST26110001', 'Stock transfer', 'StockTransfer', 'ByTransferNo'],
    ['FT26110001', 'Fund transfer', 'FundTransfer', 'ByTransferNo'],
    ['DP26110001', 'Deposit', 'DepositWithdraw', 'ByVoucherNo'],
    ['WD26110001', 'Withdrawal', 'DepositWithdraw', 'ByVoucherNo'],
    ['LN26110001', 'Loan voucher', 'Loan', 'ByVoucherNo'],
    ['RC26110001', 'Receipt', 'Receipt', 'ByReceiptNo'],
    ['PY26110001', 'Supplier payment', 'Payment', 'ByPaymentNo'],
  ])('%s is a %s', (input, label, resource, segment) => {
    expect(documentKind(input)).toMatchObject({ label, resource, segment });
  });

  it.each(['', 'Branches', 'BLI', 'XX26110001', 'BLI2611', 'BLI26110001x'])('%s is not a document number', (input) => {
    expect(documentKind(input)).toBeNull();
  });
});

describe('summarizeDocument', () => {
  it('reads an invoice: party, facts, figures in order, and lines', () => {
    const doc = summarizeDocument(documentKind('BLI26110001')!, {
      id: 1,
      invoiceNo: 'BLI26110001',
      invoiceDate: '2026-11-30T00:00:00',
      customerName: 'Shanti Diagnostic Centre',
      branchName: 'Dhaka Head Office',
      paymentMode: 'Bank',
      paymentAccountName: 'Dutch-Bangla Bank',
      total: 1065000,
      discountAmount: 5000,
      netTotal: 1060000,
      receiveAmount: 500000,
      totalDue: 560000,
      remarks: 'Demo sale',
      details: [{ itemName: 'Analyser', serialNo: 'SN-1', quantity: 1, salesPrice: 1050000, total: 1050000 }],
    });
    expect(doc).toMatchObject({ id: 1, number: 'BLI26110001', date: '2026-11-30', party: 'Shanti Diagnostic Centre', remarks: 'Demo sale' });
    expect(doc.facts).toEqual(['Dhaka Head Office', 'Bank · Dutch-Bangla Bank']);
    expect(doc.figures.map((figure) => figure.label)).toEqual(['Total', 'Discount', 'Net total', 'Received', 'Due at entry']);
    expect(doc.lines).toEqual([{ label: 'Analyser · SN SN-1', quantity: 1, rate: 1050000, amount: 1050000 }]);
  });

  it('shows a transfer as a branch pair and a receipt line by invoice number', () => {
    expect(summarizeDocument(documentKind('ST26110001')!, { transferNo: 'ST26110001', fromBranchName: 'A', toBranchName: 'B' }).party).toBe('A → B');
    const receipt = summarizeDocument(documentKind('RC26110001')!, {
      receiptNo: 'RC26110001',
      amount: 100,
      details: [{ invoiceNo: 'BLI26110001', amount: 100 }],
    });
    expect(receipt.lines[0]).toMatchObject({ label: 'BLI26110001', amount: 100, quantity: null });
  });
});

describe('findDocument', () => {
  it('asks the By…No route once and summarizes the answer', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ id: 7, receiptNo: 'RC26110001', receiptDate: '2026-11-30', amount: 5 } as never);
    const doc = await findDocument('rc26110001');
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe('Receipt/ByReceiptNo/RC26110001');
    expect(doc).toMatchObject({ id: 7, number: 'RC26110001', date: '2026-11-30' });
  });

  it('reports a 404 as not found', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new ApiError(404, 'Not found', { success: false }));
    await expect(findDocument('BLI26119999')).rejects.toMatchObject({ notFound: true, message: 'No sales invoice has this number.' });
  });

  it('reports other failures with the reason, not as not found', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new ApiError(500, 'Server error', null));
    const error = await findDocument('BLI26110001').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DocumentLookupError);
    expect(error).toMatchObject({ notFound: false, message: 'Could not look it up: Server error' });
  });
});

describe('documentLink', () => {
  const invoice = summarizeDocument(documentKind('BLI26110003')!, { id: 3, invoiceNo: 'BLI26110003', invoiceDate: '2026-10-02' });
  const transfer = summarizeDocument(documentKind('ST26110001')!, { id: 4, transferNo: 'ST26110001', transferDate: '2026-11-30' });

  it('opens the list on the document, widened back to its date', () => {
    expect(documentLink(invoice, 'view')).toEqual({
      path: '/sales/invoices',
      queryParams: { q: 'BLI26110003', from: '2026-10-02', open: 'view' },
    });
  });

  it('edits invoices on their own page and other documents in their list', () => {
    expect(documentLink(invoice, 'edit')).toEqual({ path: '/sales/invoices/edit', queryParams: { id: '3' } });
    expect(documentLink(transfer, 'edit')).toEqual({
      path: '/inventory/transfers',
      queryParams: { q: 'ST26110001', from: '2026-11-30', open: 'edit' },
    });
  });
});
