import { Route, Routes } from '@angular/router';
import { screenGuard } from './layout/access-guard';
import { confirmLeave } from './layout/leave-guard';

const APP = 'BioPro POS';

type Loader = NonNullable<Route['loadComponent']>;

/** One screen: its path, tab title, component and any configuration it takes as inputs. */
function page(path: string, title: string, loadComponent: Loader, data?: Record<string, unknown>): Route {
  return { path, title: `${title} · ${APP}`, loadComponent, data };
}

/** Section roots have no screen of their own; they open the section's first one. */
const root = (path: string, to: string): Route => ({ path, pathMatch: 'full', redirectTo: to });

const master = () => import('./features/masters/master-page').then((m) => m.MasterPage);
const cashAccounts = () => import('./features/cash-bank/cash-accounts').then((m) => m.CashAccountsPage);
const partyLedger = () => import('./features/parties/party-ledger').then((m) => m.PartyLedgerPage);
const settlement = () => import('./features/parties/settlement').then((m) => m.SettlementPage);
const salesForm = () => import('./features/sales/sales-form').then((m) => m.SalesFormPage);
const purchaseForm = () => import('./features/purchase/purchase-form').then((m) => m.PurchaseFormPage);

export const routes: Routes = [
  page('login', 'Sign in', () => import('./features/auth/login').then((m) => m.LoginPage)),
  {
    path: '',
    loadComponent: () => import('./layout/shell').then((m) => m.AppShell),
    canActivateChild: [screenGuard],
    children: [
      root('', 'dashboard'),
      page('dashboard', 'Dashboard', () => import('./features/dashboard/dashboard').then((m) => m.DashboardPage)),
      page('pos', 'POS terminal', () => import('./features/pos/pos-terminal').then((m) => m.PosTerminalPage)),

      root('catalogue', 'catalogue/items'),
      page('catalogue/items', 'Item registration', () => import('./features/items/items').then((m) => m.ItemsPage)),
      page('suppliers', 'Supplier registration', () =>
        import('./features/suppliers/suppliers').then((m) => m.SuppliersPage),
      ),

      root('customers', 'customers/list'),
      page('customers/list', 'Customer registration', () =>
        import('./features/customers/customers').then((m) => m.CustomersPage),
      ),
      page('customers/prices', 'Customer price list', () =>
        import('./features/customers/customer-prices').then((m) => m.CustomerPricesPage),
      ),
      page('customers/openings', 'Customer openings', () =>
        import('./features/customers/customer-openings').then((m) => m.CustomerOpeningsPage),
      ),

      root('sales', 'sales/invoices'),
      page('sales/invoices', 'Sales invoices', () => import('./features/sales/sales-list').then((m) => m.SalesListPage)),
      { ...page('sales/invoices/new', 'New invoice', salesForm), canDeactivate: [confirmLeave] },
      page('sales/invoices/edit', 'Edit invoice', salesForm),
      page('sales/returns', 'Sales returns', () =>
        import('./features/sales/sales-returns').then((m) => m.SalesReturnsPage),
      ),
      page('sales/courier', 'Courier board', () =>
        import('./features/sales/courier-board').then((m) => m.CourierBoardPage),
      ),

      root('purchase', 'purchase/entries'),
      page('purchase/entries', 'Purchase entries', () =>
        import('./features/purchase/purchase-list').then((m) => m.PurchaseListPage),
      ),
      { ...page('purchase/entries/new', 'New purchase', purchaseForm), canDeactivate: [confirmLeave] },
      page('purchase/entries/edit', 'Edit purchase', purchaseForm),
      page('purchase/returns', 'Purchase returns', () =>
        import('./features/purchase/purchase-returns').then((m) => m.PurchaseReturnsPage),
      ),

      root('inventory', 'inventory/stock'),
      page('inventory/stock', 'Stock balance', () =>
        import('./features/stock/stock-balance').then((m) => m.StockBalancePage),
      ),
      page('inventory/ledger', 'Stock ledger', () =>
        import('./features/stock/stock-ledger').then((m) => m.StockLedgerPage),
      ),
      page('inventory/transfers', 'Stock transfers', () =>
        import('./features/stock/stock-transfers').then((m) => m.StockTransfersPage),
      ),
      page('inventory/openings', 'Opening stock', () =>
        import('./features/stock/item-openings').then((m) => m.ItemOpeningsPage),
      ),

      root('finance', 'finance/receipts'),
      page('finance/receipts', 'Receipts', settlement, { kind: 'receipt' }),
      page('finance/payments', 'Payments', settlement, { kind: 'payment' }),
      page('finance/customer-ledger', 'Customer ledger', partyLedger, { kind: 'customer' }),
      page('finance/supplier-ledger', 'Supplier ledger', partyLedger, { kind: 'supplier' }),

      root('loans', 'loans/vouchers'),
      page('loans/vouchers', 'Loan vouchers', () =>
        import('./features/loans/loan-vouchers').then((m) => m.LoanVouchersPage),
      ),
      page('loans/balance', 'Loan balance', () =>
        import('./features/loans/loan-balance').then((m) => m.LoanBalancePage),
      ),
      page('loans/ledger', 'Loan ledger', () => import('./features/loans/loan-ledger').then((m) => m.LoanLedgerPage)),
      page('loans/parties', 'Loan parties', () =>
        import('./features/loans/loan-parties').then((m) => m.LoanPartiesPage),
      ),

      root('cash', 'cash/book'),
      page('cash/book', 'Cash book', () => import('./features/cash-bank/cash-book').then((m) => m.CashBookPage)),
      page('cash/in-hand', 'Cash in hand', cashAccounts, {
        config: {
          mode: 'Cash',
          title: 'Cash in hand',
          singular: 'cash account',
          subtitle: 'Tills and petty-cash floats that documents can settle against.',
          icon: 'money',
        },
      }),
      page('cash/at-bank', 'Bank entry', cashAccounts, {
        config: {
          mode: 'Bank',
          title: 'Bank entry',
          singular: 'bank account',
          subtitle: 'Bank accounts that receive takings, pay suppliers and carry loans.',
          icon: 'bank',
        },
      }),
      page('cash/transfers', 'Fund transfers', () =>
        import('./features/cash-bank/fund-transfers').then((m) => m.FundTransfersPage),
      ),
      page('cash/deposits', 'Deposits & withdrawals', () =>
        import('./features/cash-bank/deposit-withdrawals').then((m) => m.DepositWithdrawalsPage),
      ),

      root('expenses', 'expenses/report'),
      page('expenses/report', 'Expense report', () =>
        import('./features/expenses/expense-report').then((m) => m.ExpenseReportPage),
      ),
      page('expenses/names', 'Expense names', () =>
        import('./features/expenses/expense-names').then((m) => m.ExpenseNamesPage),
      ),
      page('expenses/heads', 'Expense heads', () =>
        import('./features/expenses/expense-heads').then((m) => m.ExpenseHeadsPage),
      ),

      root('reports', 'reports/daily-sales'),
      page('reports/daily-sales', 'Daily sales', () =>
        import('./features/reports/daily-sales').then((m) => m.DailySalesReportPage),
      ),
      page('reports/gross-profit', 'Gross profit', () =>
        import('./features/reports/gross-profit').then((m) => m.GrossProfitReportPage),
      ),
      page('reports/top-items', 'Top items', () =>
        import('./features/reports/top-items').then((m) => m.TopItemsReportPage),
      ),
      page('reports/staff', 'Staff & referral', () =>
        import('./features/reports/staff-sales').then((m) => m.StaffSalesReportPage),
      ),

      root('people', 'people/employees'),
      page('people/employees', 'Employees', () =>
        import('./features/employees/employees').then((m) => m.EmployeesPage),
      ),
      page('people/departments', 'Departments', master, {
        config: {
          resource: 'departments',
          title: 'Departments',
          singular: 'department',
          subtitle: 'Teams employees are assigned to.',
          icon: 'briefcase',
        },
      }),

      root('admin', 'admin/branches'),
      page('admin/branches', 'Branches', master, {
        config: {
          resource: 'branches',
          title: 'Branches',
          singular: 'branch',
          subtitle: 'Outlets and warehouses that hold stock and raise documents.',
          icon: 'store',
        },
      }),
      page('admin/couriers', 'Couriers', master, {
        config: {
          resource: 'couriers',
          title: 'Couriers',
          singular: 'courier',
          subtitle: 'Delivery partners attached to sales invoices.',
          icon: 'truck',
        },
      }),
      page('admin/users', 'Users & access', () => import('./features/admin/users').then((m) => m.UsersPage)),
      page('admin/menus', 'Menu registry', () => import('./features/admin/menus').then((m) => m.MenusPage)),
      page('admin/gallery', 'Image gallery', () => import('./features/admin/gallery').then((m) => m.GalleryPage)),
      page('admin/settings', 'Workspace settings', () =>
        import('./features/admin/settings').then((m) => m.SettingsPage),
      ),
    ],
  },
  {
    path: '**',
    title: `Page not found · ${APP}`,
    loadComponent: () => import('./features/not-found').then((m) => m.NotFoundPage),
  },
];
