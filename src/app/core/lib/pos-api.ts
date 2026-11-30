import { api, CrudEndpoint } from "./api";
import {
  mapList,
  one,
  toCashBookRow,
  toCashLedger,
  toDailySales,
  toDepositWithdraw,
  toExpenseName,
  toGrossProfit,
  toOutstanding,
  toPartyBalance,
  toPartyLedger,
  toPurchaseEntry,
  toPurchaseReturn,
  toSalesEntry,
  toSalesReturn,
  toStaffSales,
  toStockLedger,
  toStockRow,
  toTopItem,
} from "./normalize";
import type {
  AppUser,
  CashAccount,
  CashBookRow,
  CashLedgerRow,
  Customer,
  CustomerItemPrice,
  CustomerItemPriceBatch,
  CustomerOpening,
  DailySalesRow,
  DepositWithdraw,
  Employee,
  ExpenseName,
  FundTransfer,
  GalleryImage,
  GrossProfitRow,
  Id,
  Item,
  ItemOpening,
  LoanParty,
  LoanVoucher,
  MenuItem,
  MenuPermissionNode,
  NamedEntity,
  OutstandingInvoice,
  PartyBalanceRow,
  PartyLedger,
  PaymentVoucher,
  PurchaseEntry,
  PurchaseReturn,
  Receipt,
  SalesEntry,
  SalesReturn,
  SearchFilter,
  StaffSalesRow,
  StockLedgerRow,
  StockRow,
  StockTransfer,
  Supplier,
  TopItemRow,
} from "./models";

/**
 * One typed facade over every endpoint in the collection. CRUD resources are
 * `CrudEndpoint` instances; the read-only, computed endpoints (stock, cash book,
 * ledgers, reports) are explicit methods.
 */
export const posApi = {
  /* Setup & masters ------------------------------------------------ */
  branches: new CrudEndpoint<NamedEntity>("Branch"),
  couriers: new CrudEndpoint<NamedEntity>("CourierName"),
  departments: new CrudEndpoint<NamedEntity>("Department"),
  categories: new CrudEndpoint<NamedEntity>("Category"),
  units: new CrudEndpoint<NamedEntity>("Unit"),
  origins: new CrudEndpoint<NamedEntity>("Origin"),
  brands: new CrudEndpoint<NamedEntity>("Brand"),
  areas: new CrudEndpoint<NamedEntity>("Area"),
  referrals: new CrudEndpoint<NamedEntity>("Referred"),

  /* Catalogue ------------------------------------------------------ */
  items: new CrudEndpoint<Item>("ItemRegistration"),
  itemOpenings: new CrudEndpoint<ItemOpening>("ItemOpening"),

  /* Parties -------------------------------------------------------- */
  customers: new CrudEndpoint<Customer>("CustomerRegistration"),
  customerOpenings: new CrudEndpoint<CustomerOpening>("CustomerOpening"),
  customerItemPrices: new CrudEndpoint<CustomerItemPrice>("CustomerItemPrice"),
  suppliers: new CrudEndpoint<Supplier>("SupplierRegistration"),

  /* Cash & bank ---------------------------------------------------- */
  cashAccounts: new CrudEndpoint<CashAccount>("CashInHand"),
  bankAccounts: new CrudEndpoint<CashAccount>("CashAtBank"),
  fundTransfers: new CrudEndpoint<FundTransfer>("FundTransfer"),
  depositWithdrawals: new CrudEndpoint<DepositWithdraw, SearchFilter>("DepositWithdraw", toDepositWithdraw),

  /* Expenses ------------------------------------------------------- */
  expenseHeads: new CrudEndpoint<NamedEntity>("ExpenseHead"),
  expenseNames: new CrudEndpoint<ExpenseName, SearchFilter>("ExpenseName", toExpenseName),

  /* Loans ---------------------------------------------------------- */
  loanParties: new CrudEndpoint<LoanParty>("LoanParty"),
  loans: new CrudEndpoint<LoanVoucher, SearchFilter>("Loan"),

  /* Documents ------------------------------------------------------ */
  sales: new CrudEndpoint<SalesEntry, SearchFilter>("SalesEntry", toSalesEntry),
  salesReturns: new CrudEndpoint<SalesReturn, SearchFilter>("SalesReturn", toSalesReturn),
  purchases: new CrudEndpoint<PurchaseEntry, SearchFilter>("PurchaseEntry", toPurchaseEntry),
  purchaseReturns: new CrudEndpoint<PurchaseReturn, SearchFilter>("PurchaseReturn", toPurchaseReturn),
  stockTransfers: new CrudEndpoint<StockTransfer, SearchFilter>("StockTransfer"),
  receipts: new CrudEndpoint<Receipt, SearchFilter>("Receipt"),
  payments: new CrudEndpoint<PaymentVoucher, SearchFilter>("Payment"),

  /* People & media ------------------------------------------------- */
  employees: new CrudEndpoint<Employee>("Employee"),
  gallery: new CrudEndpoint<GalleryImage>("ImageGallery"),
  menus: new CrudEndpoint<MenuItem>("Menu"),
  users: new CrudEndpoint<AppUser>("User"),

  /* ---------------------------------------------------------------- *
   * Read-only, computed endpoints
   * ---------------------------------------------------------------- */
  // Every report and ledger goes through an adapter in `normalize.ts`: the
  // live API's field names differ from the collection the screens follow.
  stock: (filter: SearchFilter = {}): Promise<StockRow[]> => api.post<unknown>("Stock/Search", filter).then(mapList(toStockRow)),
  stockLedger: (filter: SearchFilter = {}): Promise<StockLedgerRow[]> => api.post<unknown>("Stock/Ledger", filter).then(toStockLedger),
  cashBalance: (filter: SearchFilter = {}): Promise<CashBookRow[]> =>
    api.post<unknown>("CashBook/Balance", filter).then(mapList(toCashBookRow)),
  cashLedger: (filter: SearchFilter = {}): Promise<CashLedgerRow[]> => api.post<unknown>("CashBook/Ledger", filter).then(toCashLedger),
  customerBalances: (filter: SearchFilter = {}): Promise<PartyBalanceRow[]> =>
    api.post<unknown>("PartyLedger/CustomerBalance", filter).then(mapList(toPartyBalance)),
  supplierBalances: (filter: SearchFilter = {}): Promise<PartyBalanceRow[]> =>
    api.post<unknown>("PartyLedger/SupplierBalance", filter).then(mapList(toPartyBalance)),
  customerLedger: (filter: SearchFilter): Promise<PartyLedger> =>
    api.post<unknown>("PartyLedger/CustomerLedger", filter).then(toPartyLedger),
  supplierLedger: (filter: SearchFilter): Promise<PartyLedger> =>
    api.post<unknown>("PartyLedger/SupplierLedger", filter).then(toPartyLedger),
  outstandingSales: (customerId: Id): Promise<OutstandingInvoice[]> =>
    api.get<unknown>(`Receipt/Outstanding/${customerId}`).then(mapList(toOutstanding)),
  outstandingPurchases: (supplierId: Id): Promise<OutstandingInvoice[]> =>
    api.get<unknown>(`Payment/Outstanding/${supplierId}`).then(mapList(toOutstanding)),
  dailySales: (filter: SearchFilter): Promise<DailySalesRow[]> => api.post<unknown>("Report/DailySales", filter).then(mapList(toDailySales)),
  grossProfit: (filter: SearchFilter): Promise<GrossProfitRow[]> =>
    api.post<unknown>("Report/GrossProfit", filter).then(mapList(toGrossProfit)),
  topItems: (filter: SearchFilter): Promise<TopItemRow[]> => api.post<unknown>("Report/TopItems", filter).then(mapList(toTopItem)),
  employeeSales: (filter: SearchFilter): Promise<StaffSalesRow[]> =>
    api.post<unknown>("Report/EmployeeSales", filter).then(mapList(toStaffSales)),
  referredSales: (filter: SearchFilter): Promise<StaffSalesRow[]> =>
    api.post<unknown>("Report/ReferredSales", filter).then(mapList(toStaffSales)),
  menuTree: (userId: Id, silent = false) => api.get<MenuPermissionNode[]>("Menu/GenerateTreeData", { userId }, silent),

  /** `PUT /SalesEntry/{id}/CourierCondition` — the courier board's only write. */
  updateCourierCondition: (salesEntryId: Id, courierCondition: number): Promise<SalesEntry> =>
    api.put<unknown>(`SalesEntry/${salesEntryId}/CourierCondition`, { courierCondition }).then(one(toSalesEntry)),

  /** `POST /CustomerItemPrice/SaveAll` — creates the customer's price list in one go. */
  saveCustomerPrices: (batch: CustomerItemPriceBatch) =>
    api.post<CustomerItemPrice[]>("CustomerItemPrice/SaveAll", batch),

  /** `PATCH /CustomerItemPrice` — rewrites rates already on the customer's list. */
  updateCustomerPrices: (batch: CustomerItemPriceBatch) =>
    api.patch<CustomerItemPrice[]>("CustomerItemPrice", batch),

  /** `POST /Loan/Balance` — raw rows; normalise with `toLoanBalanceRows`. */
  loanBalance: (filter: SearchFilter = {}) => api.post<unknown>("Loan/Balance", filter),

  /** `POST /Loan/Ledger` — raw statement; normalise with `toLoanLedger`. */
  loanLedger: (filter: SearchFilter) => api.post<unknown>("Loan/Ledger", filter),

  /** `GET /p/T`: API and database connectivity, e.g. `{ api: "API OK", database: "Database OK" }`. */
  health: (): Promise<{ api?: string; database?: string }> => api.get("T", undefined, true),

  /** `POST /ContactMail` — `fullName`, `phone` and `message` are required. */
  contactMail: (payload: { fullName: string; phone: string; email?: string; subject?: string; message: string }) =>
    api.post("ContactMail", payload),
};

/**
 * Takes the amounts receipt/payment vouchers allocated to each invoice off its due.
 * The API's `totalDue` is the balance at the moment of entry and never moves, so
 * without this a part-settled invoice keeps showing its original due.
 */
function netOfVouchers<T extends { id: Id; dueAmount?: number | null }>(
  invoices: T[],
  allocations: { invoiceId: Id | null | undefined; amount: number }[],
): T[] {
  const settled = new Map<number, number>();
  for (const { invoiceId, amount } of allocations) {
    if (invoiceId != null) settled.set(Number(invoiceId), (settled.get(Number(invoiceId)) ?? 0) + (amount || 0));
  }
  return invoices.map((invoice) => {
    const paid = settled.get(Number(invoice.id));
    if (!paid) return invoice;
    return { ...invoice, dueAmount: Math.max(0, Math.round(((invoice.dueAmount ?? 0) - paid) * 100) / 100) };
  });
}

/** Sales invoices whose `dueAmount` is what is still owed after receipts. */
export async function salesWithSettlements(filter: SearchFilter = {}): Promise<SalesEntry[]> {
  // Receipts are never dated before the invoice they settle, so the range's start is enough.
  const [invoices, receipts] = await Promise.all([
    posApi.sales.search(filter),
    posApi.receipts.search({ fromDate: filter.fromDate }, true).catch(() => [] as Receipt[]),
  ]);
  return netOfVouchers(
    invoices,
    receipts.flatMap((voucher) => (voucher.details ?? []).map((line) => ({ invoiceId: line.salesEntryId, amount: line.amount }))),
  );
}

/** Purchase invoices whose `dueAmount` is what is still payable after supplier payments. */
export async function purchasesWithSettlements(filter: SearchFilter = {}): Promise<PurchaseEntry[]> {
  const [invoices, payments] = await Promise.all([
    posApi.purchases.search(filter),
    posApi.payments.search({ fromDate: filter.fromDate }, true).catch(() => [] as PaymentVoucher[]),
  ]);
  return netOfVouchers(
    invoices,
    payments.flatMap((voucher) => (voucher.details ?? []).map((line) => ({ invoiceId: line.purchaseEntryId, amount: line.amount }))),
  );
}
