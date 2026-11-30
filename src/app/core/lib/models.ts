/**
 * Domain model for the POS API.
 *
 * Every shape here mirrors a request or response body documented in the
 * `POS API` Postman collection. Ids are `number` because the collection seeds
 * them as integers, while document numbers (invoice / receipt / transfer) are
 * server-generated strings such as `BLI26080001`.
 */

/** The API wraps most payloads; a few endpoints return the bare object. */
export interface ApiEnvelope<T> {
  data?: T;
  success?: boolean;
  message?: string;
}

export type Id = number;

export interface Audited {
  postBy?: string | null;
  postDate?: string | null;
  editBy?: string | null;
  editDate?: string | null;
  /** Stamped on every save by the newer modules (expenses, deposits) instead of the dates above. */
  lastUpdated?: string | null;
}

/* ------------------------------------------------------------------ *
 * Authentication
 * ------------------------------------------------------------------ */
export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthTokens {
  token: string;
  refreshToken: string;
  expiresIn?: number;
  userId?: Id;
  userName?: string;
  displayName?: string;
  roles?: string[];
}

export interface SessionUser {
  id: Id;
  userName: string;
  displayName: string;
  role: string;
  branchId?: Id;
  avatarHue?: number;
}

/* ------------------------------------------------------------------ *
 * Menu & users
 * ------------------------------------------------------------------ */
export type PermissionKey = 'view' | 'create' | 'edit' | 'delete';

/** `Menu/Search` answers a bare array of these. The API has no ordering field. */
export interface MenuItem extends Audited {
  id: Id;
  menuName: string;
  parentMenuId: Id | null;
  url: string;
  icon: string;
  /** Inactive menus are left out of users' menus; the API defaults new ones to false. */
  isActive: boolean;
  permissionsKey: PermissionKey[];
}

export interface PermissionFlag {
  permission: PermissionKey;
  isSelected: boolean;
}

/** One menu in `Menu/GenerateTreeData?userId=` — nested, with a flag per permission key. */
export interface MenuPermissionNode {
  /** The menu's id. */
  id: Id;
  parentMenuId: Id | null;
  menuName: string;
  isSelected: boolean;
  permissionsKey: PermissionFlag[];
  children: MenuPermissionNode[];
}

export interface AppUser extends Audited {
  id: Id;
  userName: string;
  password?: string;
  isActive: boolean;
  menuPermissions: MenuPermissionNode[];
}

/* ------------------------------------------------------------------ *
 * Simple "name only" masters. One shape covers ten endpoints:
 * Branch, CourierName, Department, Category, Unit, Origin, Brand,
 * Area, Referred and ExpenseHead.
 * ------------------------------------------------------------------ */
export interface NamedEntity extends Audited {
  id: Id;
  name: string;
}

/* ------------------------------------------------------------------ *
 * Items & stock
 * ------------------------------------------------------------------ */
export interface Item extends Audited {
  id: Id;
  code: string;
  name: string;
  model: string;
  categoryId: Id | null;
  unitId: Id | null;
  brandId: Id | null;
  originId: Id | null;
  purchasePrice: number;
  salesPrice: number;
  reorderQuantity: number;
  description: string;
  /** Denormalised for grids; the API returns these on Search. */
  categoryName?: string;
  unitName?: string;
  brandName?: string;
  originName?: string;
  stock?: number;
}

export interface ItemOpening extends Audited {
  id: Id;
  itemId: Id | null;
  branchId: Id | null;
  openingDate: string;
  quantity: number;
  rate: number;
  remarks: string;
  itemName?: string;
  branchName?: string;
}

export interface StockRow {
  itemId: Id;
  itemCode: string;
  itemName: string;
  branchId: Id;
  branchName: string;
  categoryName: string;
  opening: number;
  purchase: number;
  purchaseReturn: number;
  sales: number;
  salesReturn: number;
  transferIn: number;
  transferOut: number;
  balance: number;
  rate: number;
  value: number;
  reorderQuantity: number;
}

export interface StockLedgerRow {
  date: string;
  documentNo: string;
  documentType: string;
  itemId: Id;
  itemName: string;
  branchName: string;
  inQty: number;
  outQty: number;
  balance: number;
  remarks: string;
}

export interface StockTransferDetail {
  itemId: Id | null;
  quantity: number;
  remarks?: string;
  itemName?: string;
}

export interface StockTransfer extends Audited {
  id: Id;
  transferNo: string;
  transferDate: string;
  fromBranchId: Id | null;
  toBranchId: Id | null;
  details: StockTransferDetail[];
  remarks: string;
  fromBranchName?: string;
  toBranchName?: string;
  totalQuantity?: number;
}

/* ------------------------------------------------------------------ *
 * Parties
 * ------------------------------------------------------------------ */
export type OpeningType = 'Dr' | 'Cr';

export interface Customer extends Audited {
  id: Id;
  customerName: string;
  contactNumber: string;
  address: string;
  contactPerson: string;
  contactPersonMobileNo: string;
  areaId: Id | null;
  referredId: Id | null;
  areaName?: string;
  referredName?: string;
  balance?: number;
}

export interface CustomerOpening extends Audited {
  id: Id;
  customerId: Id | null;
  openingDate: string;
  openingType: OpeningType;
  amount: number;
  remarks: string;
  customerName?: string;
}

export interface Supplier extends Audited {
  id: Id;
  supplierName: string;
  mobileNumber: string;
  address: string;
  openingBalance: number;
  openingType: OpeningType;
  openingDate: string;
  balance?: number;
}

export interface PartyBalanceRow {
  partyId: Id;
  partyName: string;
  contact: string;
  opening: number;
  debit: number;
  credit: number;
  balance: number;
}

export interface PartyLedgerRow {
  date: string;
  documentNo: string;
  particulars: string;
  debit: number;
  credit: number;
  balance: number;
}

/** `PartyLedger/CustomerLedger` and `/SupplierLedger`: a statement head and its rows. */
export interface PartyLedger {
  partyId: Id;
  partyName: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  rows: PartyLedgerRow[];
}

/* ------------------------------------------------------------------ *
 * Cash & bank
 * ------------------------------------------------------------------ */
export type PaymentMode = 'Cash' | 'Bank';

export interface CashAccount extends Audited {
  id: Id;
  name: string;
  openingBalance: number;
  openingDate: string;
  balance?: number;
}

export interface CashBookRow {
  mode: PaymentMode;
  accountId: Id;
  accountName: string;
  opening: number;
  inflow: number;
  outflow: number;
  balance: number;
}

export interface CashLedgerRow {
  date: string;
  documentNo: string;
  particulars: string;
  mode: PaymentMode;
  accountName: string;
  transactionType: 'In' | 'Out';
  amount: number;
  balance: number;
}

export interface FundTransfer extends Audited {
  id: Id;
  transferNo: string;
  transferDate: string;
  fromMode: PaymentMode;
  fromAccountId: Id | null;
  toMode: PaymentMode;
  toAccountId: Id | null;
  amount: number;
  referenceNo: string;
  remarks: string;
  fromAccountName?: string;
  toAccountName?: string;
}

/** The API's own words: anything else is rejected with "Voucher Type must be 'Deposit' or 'Withdrawal'". */
export type DepositWithdrawType = 'Deposit' | 'Withdrawal';

/**
 * Money brought into, or paid out of, one cash or bank account with no party
 * on the other side: capital introduced, expenses, drawings. Each voucher
 * writes one cash book row; the voucher number (`DP…` / `WD…`) is issued on save.
 */
export interface DepositWithdraw extends Audited {
  id: Id;
  voucherNo: string;
  voucherDate: string;
  voucherType: DepositWithdrawType;
  mode: PaymentMode;
  accountId: Id | null;
  amount: number;
  /** What the money was for — on withdrawals, usually an expense name. */
  particulars: string;
  referenceNo: string;
  remarks: string;
  accountName?: string;
}

/* ------------------------------------------------------------------ *
 * Expenses
 * ------------------------------------------------------------------ */

/** One expense under a head ("Electricity Bill" under "Utilities"). Names are unique within a head. */
export interface ExpenseName extends Audited {
  id: Id;
  expenseHeadId: Id | null;
  name: string;
  remarks: string;
  expenseHeadName?: string;
}

/* ------------------------------------------------------------------ *
 * Purchase
 * ------------------------------------------------------------------ */
export interface PurchaseDetail {
  itemId: Id | null;
  purchasePrice: number;
  /** Optional: when sent, the API copies it onto the item master's sales price. */
  salesPrice?: number;
  quantity: number;
  itemName?: string;
  itemCode?: string;
}

export interface PurchaseEntry extends Audited {
  id: Id;
  invoiceNo: string;
  receiptNo: string;
  receiptDate: string;
  branchId: Id | null;
  supplierId: Id | null;
  details: PurchaseDetail[];
  discount: number;
  cashPayment: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  remarks: string;
  supplierName?: string;
  branchName?: string;
  grossAmount?: number;
  netAmount?: number;
  dueAmount?: number;
}

export interface PurchaseReturn extends Audited {
  id: Id;
  returnNo: string;
  returnDate: string;
  branchId: Id | null;
  supplierId: Id | null;
  purchaseEntryId: Id | null;
  details: PurchaseDetail[];
  discount: number;
  cashReceive: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  remarks: string;
  supplierName?: string;
  netAmount?: number;
}

/* ------------------------------------------------------------------ *
 * Sales
 * ------------------------------------------------------------------ */
/** The API's own words: anything but these two is rejected with a validation error. */
export type DiscountType = 'Percent' | 'Tk';

/** Courier lifecycle, as stored by `courierCondition` on a sales entry. */
export const COURIER_CONDITIONS = [
  { value: 1, label: 'Booked', tone: 'info' },
  { value: 2, label: 'In transit', tone: 'warn' },
  { value: 3, label: 'Delivered', tone: 'pos' },
  { value: 4, label: 'Returned', tone: 'neg' },
] as const;

export interface SalesDetail {
  itemId: Id | null;
  salesPrice: number;
  quantity: number;
  serialNo: string;
  itemName?: string;
  itemCode?: string;
  purchasePrice?: number;
}

export interface SalesEntry extends Audited {
  id: Id;
  invoiceNo: string;
  invoiceDate: string;
  branchId: Id | null;
  customerId: Id | null;
  byReferredId: Id | null;
  byEmployeeId: Id | null;
  courierNameId: Id | null;
  courierCondition: number;
  details: SalesDetail[];
  discount: number;
  discountType: DiscountType;
  receiveAmount: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  remarks: string;
  customerName?: string;
  branchName?: string;
  employeeName?: string;
  referredName?: string;
  courierName?: string;
  grossAmount?: number;
  netAmount?: number;
  dueAmount?: number;
}

export interface SalesReturn extends Audited {
  id: Id;
  returnNo: string;
  returnDate: string;
  branchId: Id | null;
  customerId: Id | null;
  salesEntryId: Id | null;
  details: SalesDetail[];
  discount: number;
  discountType?: DiscountType;
  refundAmount: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  remarks: string;
  customerName?: string;
  netAmount?: number;
}

/** A customer-specific selling rate for one item, used instead of the item price. */
export interface CustomerItemPrice extends Audited {
  id: Id;
  customerId: Id;
  itemId: Id;
  salesPrice: number;
  remarks: string;
  customerName?: string;
  itemName?: string;
  itemCode?: string;
  /** The item's standard sales price, returned alongside the agreed rate. */
  defaultSalesPrice?: number;
}

/** Body of `POST /CustomerItemPrice/SaveAll` and `PATCH /CustomerItemPrice`. */
export interface CustomerItemPriceBatch {
  customerId: Id;
  items: { itemId: Id; salesPrice: number; remarks?: string }[];
  postBy?: string;
}

/* ------------------------------------------------------------------ *
 * Loans
 * ------------------------------------------------------------------ */

/**
 * Taken and Collect bring money in; Repay and Given send it out.
 * Taken/Repay move what we owe a party, Given/Collect what they owe us.
 */
export type LoanType = "Taken" | "Repay" | "Given" | "Collect";

export interface LoanParty extends Audited {
  id: Id;
  name: string;
  contactNumber: string;
  address: string;
  remarks: string;
}

export interface LoanVoucher extends Audited {
  id: Id;
  voucherNo: string;
  voucherDate: string;
  loanPartyId: Id | null;
  loanType: LoanType;
  mode: PaymentMode;
  accountId: Id | null;
  amount: number;
  referenceNo: string;
  remarks: string;
  loanPartyName?: string;
  accountName?: string;
}

/** One party on `POST /Loan/Balance`. */
export interface LoanBalanceRow {
  loanPartyId: Id;
  loanPartyName: string;
  contactNumber: string;
  taken: number;
  repaid: number;
  given: number;
  collected: number;
  /** What we still owe the party (taken − repaid). */
  payable: number;
  /** What the party still owes us (given − collected). */
  receivable: number;
}

/** One voucher on a party statement, with running balances after it. */
export interface LoanLedgerRow {
  date: string;
  voucherNo: string;
  loanType: LoanType;
  mode: string;
  accountName: string;
  referenceNo: string;
  remarks: string;
  amount: number;
  payableBalance: number;
  receivableBalance: number;
}

/** `POST /Loan/Ledger` — one party's statement for a date range. */
export interface LoanLedger {
  loanPartyId: Id;
  loanPartyName: string;
  openingPayable: number;
  openingReceivable: number;
  rows: LoanLedgerRow[];
  closingPayable: number;
  closingReceivable: number;
}

/* ------------------------------------------------------------------ *
 * Receivable & payable
 * ------------------------------------------------------------------ */
export interface OutstandingInvoice {
  documentId: Id;
  documentNo: string;
  documentDate: string;
  netAmount: number;
  paidAmount: number;
  dueAmount: number;
}

export interface ReceiptDetail {
  salesEntryId: Id | null;
  amount: number;
  invoiceNo?: string;
  invoiceDate?: string;
  invoiceNetTotal?: number;
}

export interface Receipt extends Audited {
  id: Id;
  receiptNo: string;
  receiptDate: string;
  customerId: Id | null;
  amount: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  details: ReceiptDetail[];
  referenceNo: string;
  remarks: string;
  customerName?: string;
}

export interface PaymentDetail {
  purchaseEntryId: Id | null;
  amount: number;
  invoiceNo?: string;
  invoiceDate?: string;
  invoiceNetTotal?: number;
}

export interface PaymentVoucher extends Audited {
  id: Id;
  paymentNo: string;
  paymentDate: string;
  supplierId: Id | null;
  amount: number;
  paymentMode: PaymentMode;
  paymentAccountId: Id | null;
  details: PaymentDetail[];
  referenceNo: string;
  remarks: string;
  supplierName?: string;
}

/* ------------------------------------------------------------------ *
 * Employees & gallery
 * ------------------------------------------------------------------ */
export interface EmployeeDocument {
  id: Id;
  documentType: string;
  documentTitle: string;
  fileName: string;
}

export interface Employee extends Audited {
  id: Id;
  employeeCode: string;
  employeeName: string;
  fatherName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
  mobileNumber: string;
  email: string;
  nidNumber: string;
  presentAddress: string;
  branchId: Id | null;
  departmentId: Id | null;
  joiningDate: string;
  salary: number;
  isActive: boolean;
  photoUrl?: string;
  documents: EmployeeDocument[];
  branchName?: string;
  departmentName?: string;
}

export interface GalleryImage extends Audited {
  id: Id;
  type: string;
  description: string;
  imageUrl: string;
  fileName?: string;
}

/* ------------------------------------------------------------------ *
 * Reports
 * ------------------------------------------------------------------ */
export interface DailySalesRow {
  date: string;
  invoiceCount: number;
  grossAmount: number;
  discount: number;
  netAmount: number;
  received: number;
  due: number;
  /** Value of sales returns booked that day. */
  returnAmount: number;
  /** Net sales after returns. */
  netSales: number;
}

/** One item's sales against its cost for the period (`Report/GrossProfit` is per item). */
export interface GrossProfitRow {
  itemId: Id;
  itemCode: string;
  itemName: string;
  categoryName: string;
  quantity: number;
  salesAmount: number;
  costAmount: number;
  profit: number;
  marginPercent: number;
}

export interface TopItemRow {
  itemId: Id;
  itemName: string;
  itemCode: string;
  quantity: number;
  amount: number;
}

export interface StaffSalesRow {
  id: Id;
  name: string;
  invoiceCount: number;
  amount: number;
}

/* ------------------------------------------------------------------ *
 * Query filters shared by the `Search` endpoints
 * ------------------------------------------------------------------ */
export interface SearchFilter {
  search?: string;
  fromDate?: string;
  toDate?: string;
  branchId?: Id | null;
  customerId?: Id | null;
  supplierId?: Id | null;
  itemId?: Id | null;
  accountId?: Id | null;
  mode?: PaymentMode | null;
  transactionType?: 'In' | 'Out' | null;
  asOnDate?: string;
  hasDue?: boolean;
  partyId?: Id | null;
  top?: number;
  rankBy?: 'Value' | 'Quantity';
  loanPartyId?: Id | null;
  loanType?: LoanType | null;
  onlyOutstanding?: boolean;
  asOfDate?: string;
  voucherType?: DepositWithdrawType | null;
  expenseHeadId?: Id | null;
}
