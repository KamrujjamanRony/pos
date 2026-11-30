import { computed, inject, type Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router } from "@angular/router";
import { filter, map } from "rxjs";
import type { IconName } from "@/ui/icon";
import { access, allows, menuForPath } from "@/lib/permissions";
import { watch } from "@/lib/store";

type Access = ReturnType<typeof access.get>;

export interface NavLink {
  label: string;
  path: string;
}

export interface NavSection {
  label: string;
  icon: IconName;
  /** A section with a single destination links straight to it. */
  path?: string;
  links?: NavLink[];
}

/** The sidebar, grouped the way the API documentation groups its modules. */
export const NAVIGATION: NavSection[] = [
  { label: "Dashboard", icon: "dashboard", path: "/dashboard" },
  { label: "POS Terminal", icon: "zap", path: "/pos" },
  {
    // The registers a new workspace fills in before it can trade. Category,
    // unit, origin and brand are edited inside Item registration, behind a passcode.
    label: "Basic Setup",
    icon: "layers",
    links: [
      { label: "Item registration", path: "/catalogue/items" },
      { label: "Supplier registration", path: "/suppliers" },
      { label: "Customer registration", path: "/customers/list" },
      { label: "Customer price list", path: "/customers/prices" },
      { label: "Bank entry", path: "/cash/at-bank" },
    ],
  },
  {
    label: "Sales",
    icon: "receipt",
    links: [
      { label: "Invoices", path: "/sales/invoices" },
      { label: "New invoice", path: "/sales/invoices/new" },
      { label: "Sales returns", path: "/sales/returns" },
      { label: "Courier board", path: "/sales/courier" },
    ],
  },
  {
    label: "Purchase",
    icon: "truck",
    links: [
      { label: "Purchase entries", path: "/purchase/entries" },
      { label: "New purchase", path: "/purchase/entries/new" },
      { label: "Purchase returns", path: "/purchase/returns" },
    ],
  },
  {
    label: "Inventory",
    icon: "box",
    links: [
      { label: "Stock balance", path: "/inventory/stock" },
      { label: "Stock ledger", path: "/inventory/ledger" },
      { label: "Stock transfers", path: "/inventory/transfers" },
      { label: "Opening stock", path: "/inventory/openings" },
    ],
  },
  { label: "Customer openings", icon: "users", path: "/customers/openings" },
  {
    label: "Receivable & payable",
    icon: "wallet",
    links: [
      { label: "Receipts", path: "/finance/receipts" },
      { label: "Payments", path: "/finance/payments" },
      { label: "Customer ledger", path: "/finance/customer-ledger" },
      { label: "Supplier ledger", path: "/finance/supplier-ledger" },
    ],
  },
  {
    label: "Loans",
    icon: "handCoins",
    links: [
      { label: "Loan vouchers", path: "/loans/vouchers" },
      { label: "Loan balance", path: "/loans/balance" },
      { label: "Loan ledger", path: "/loans/ledger" },
      { label: "Loan parties", path: "/loans/parties" },
    ],
  },
  {
    label: "Cash & bank",
    icon: "bank",
    links: [
      { label: "Cash book", path: "/cash/book" },
      { label: "Cash in hand", path: "/cash/in-hand" },
      { label: "Fund transfers", path: "/cash/transfers" },
      { label: "Deposits & withdrawals", path: "/cash/deposits" },
    ],
  },
  {
    // Withdrawals are the expense vouchers; heads and names give them a home on the report.
    label: "Expenses",
    icon: "card",
    links: [
      { label: "Expense report", path: "/expenses/report" },
      { label: "Expense names", path: "/expenses/names" },
      { label: "Expense heads", path: "/expenses/heads" },
    ],
  },
  {
    label: "Reports",
    icon: "chart",
    links: [
      { label: "Daily sales", path: "/reports/daily-sales" },
      { label: "Gross profit", path: "/reports/gross-profit" },
      { label: "Top items", path: "/reports/top-items" },
      { label: "Staff & referral", path: "/reports/staff" },
    ],
  },
  {
    label: "People",
    icon: "briefcase",
    links: [
      { label: "Employees", path: "/people/employees" },
      { label: "Departments", path: "/people/departments" },
    ],
  },
  {
    label: "Administration",
    icon: "shield",
    links: [
      { label: "Branches", path: "/admin/branches" },
      { label: "Couriers", path: "/admin/couriers" },
      { label: "Users & access", path: "/admin/users" },
      { label: "Menu registry", path: "/admin/menus" },
      { label: "Image gallery", path: "/admin/gallery" },
      { label: "Workspace settings", path: "/admin/settings" },
    ],
  },
];

/**
 * Narrows the sidebar to the screens the user may open — the same menu grants
 * the API checks (see `permissions.ts`). "New …" links also need `create`.
 */
export function filterNavigation(current: Access): NavSection[] {
  const visible = (path: string) =>
    allows(current, menuForPath(path), "view") && (!path.endsWith("/new") || allows(current, menuForPath(path), "create"));
  return NAVIGATION.flatMap((section) => {
    if (section.path) return visible(section.path) ? [section] : [];
    const links = (section.links ?? []).filter((link) => visible(link.path));
    return links.length ? [{ ...section, links }] : [];
  });
}

/** The sidebar as the signed-in user may see it. Call in an injection context. */
export function navigation(): Signal<NavSection[]> {
  const current = watch(access);
  return computed(() => filterNavigation(current()));
}

export interface CommandEntry {
  label: string;
  path: string;
  group: string;
  icon: IconName;
}

/** Flattened index behind the ⌘K palette, for the sections the user can see. */
export const commandsFor = (navigation: readonly NavSection[]): CommandEntry[] =>
  navigation.flatMap((section) =>
    section.path
      ? [{ label: section.label, path: section.path, group: "Go to", icon: section.icon }]
      : (section.links ?? []).map((link) => ({
          label: link.label,
          path: link.path,
          group: section.label,
          icon: section.icon,
        })),
  );

/** A URL's path with any query, fragment and trailing slash removed. */
export function normalizePath(url: string | null): string {
  if (!url) return "/";
  const path = url.split(/[?#]/)[0] || "/";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** The current route's path as a signal. Call in an injection context. */
export function currentPath(): Signal<string> {
  const router = inject(Router);
  return toSignal(
    router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => normalizePath(event.urlAfterRedirects)),
    ),
    { initialValue: normalizePath(router.url) },
  );
}

/** True when `url` is `path` itself or a page beneath it. */
export function isUnder(url: string, path: string): boolean {
  return url === path || url.startsWith(`${path}/`);
}
