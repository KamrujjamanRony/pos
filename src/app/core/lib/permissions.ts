import { session, type StoredSession } from "./session";
import { createStore } from "./store";

/**
 * Screen permissions, mirroring the API exactly.
 *
 * The API registers one menu per screen (`Tb_Menu`, seeded as below) and grants
 * each user `view / create / edit / delete` per menu. Write endpoints check the
 * key named after their menu — `POST /p/ItemRegistration` needs `create` on
 * `Item Registration`. The login and refresh responses carry the grants as
 * `userMenu: [{ menuName, permissions }]`, and those grants are the only source
 * of access — including for super admins, whose `userMenu` already lists every
 * menu with all four actions. The `IsSuperAdmin` claim is not documented as a
 * permission rule, so it grants nothing here.
 */
export type Action = "view" | "create" | "edit" | "delete";

/** The menu registry as the API seeds it: name → parent. */
export const MENUS = {
  Setup: null,
  Branch: "Setup",
  "Courier Name": "Setup",
  Department: "Setup",
  Employee: "Setup",
  "Image Gallery": "Setup",
  Item: null,
  Category: "Item",
  Unit: "Item",
  Origin: "Item",
  Brand: "Item",
  "Item Registration": "Item",
  "Item Opening": "Item",
  "Stock Transfer": "Item",
  Customer: null,
  Area: "Customer",
  Referred: "Customer",
  "Customer Registration": "Customer",
  "Customer Opening": "Customer",
  "Customer Item Price": "Customer",
  Supplier: null,
  "Supplier Registration": "Supplier",
  Purchase: null,
  "Purchase Entry": "Purchase",
  "Purchase Return": "Purchase",
  Sales: null,
  "Sales Entry": "Sales",
  "Sales Return": "Sales",
  "Cash And Bank": null,
  "Cash At Bank": "Cash And Bank",
  "Cash In Hand": "Cash And Bank",
  "Fund Transfer": "Cash And Bank",
  Receipt: "Cash And Bank",
  Payment: "Cash And Bank",
  "Deposit Withdraw": "Cash And Bank",
  Loan: null,
  "Loan Party": "Loan",
  Expense: null,
  "Expense Head": "Expense",
  "Expense Name": "Expense",
  Admin: null,
  User: "Admin",
  Menu: "Admin",
} as const satisfies Record<string, string | null>;

export type MenuName = keyof typeof MENUS;

/**
 * Which menu guards each screen. Screens with no menu of their own (reports,
 * ledgers, stock books) use their module's parent menu; a parent is viewable
 * when it, or any of its children, is granted.
 */
const ROUTE_MENUS: [path: string, menu: MenuName][] = [
  ["/pos", "Sales Entry"],
  ["/catalogue/items", "Item Registration"],
  ["/suppliers", "Supplier Registration"],
  ["/customers/list", "Customer Registration"],
  ["/customers/prices", "Customer Item Price"],
  ["/customers/openings", "Customer Opening"],
  ["/sales/invoices", "Sales Entry"],
  ["/sales/returns", "Sales Return"],
  ["/sales/courier", "Sales Entry"],
  ["/purchase/entries", "Purchase Entry"],
  ["/purchase/returns", "Purchase Return"],
  ["/inventory/stock", "Item"],
  ["/inventory/ledger", "Item"],
  ["/inventory/transfers", "Stock Transfer"],
  ["/inventory/openings", "Item Opening"],
  ["/finance/receipts", "Receipt"],
  ["/finance/payments", "Payment"],
  ["/finance/customer-ledger", "Customer"],
  ["/finance/supplier-ledger", "Supplier"],
  ["/loans/vouchers", "Loan"],
  ["/loans/balance", "Loan"],
  ["/loans/ledger", "Loan"],
  ["/loans/parties", "Loan Party"],
  ["/cash/book", "Cash And Bank"],
  ["/cash/in-hand", "Cash In Hand"],
  ["/cash/at-bank", "Cash At Bank"],
  ["/cash/transfers", "Fund Transfer"],
  ["/cash/deposits", "Deposit Withdraw"],
  ["/expenses/report", "Expense"],
  ["/expenses/names", "Expense Name"],
  ["/expenses/heads", "Expense Head"],
  ["/reports", "Sales"],
  ["/people/employees", "Employee"],
  ["/people/departments", "Department"],
  ["/admin/branches", "Branch"],
  ["/admin/couriers", "Courier Name"],
  ["/admin/users", "User"],
  ["/admin/menus", "Menu"],
  ["/admin/gallery", "Image Gallery"],
  ["/admin/settings", "Admin"],
];

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** `ItemRegistration`, `Item Registration` and `item-registration` all name the same menu. */
const BY_KEY = new Map<string, MenuName>(Object.keys(MENUS).map((name) => [key(name), name as MenuName]));

export function menuNamed(name: string | null | undefined): MenuName | null {
  return name ? (BY_KEY.get(key(name)) ?? null) : null;
}

/** The menu guarding a URL path (longest match), or null for open screens like the dashboard. */
export function menuForPath(path: string): MenuName | null {
  const clean = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "").toLowerCase() || "/";
  let best: [string, MenuName] | null = null;
  for (const entry of ROUTE_MENUS) {
    const [prefix] = entry;
    if ((clean === prefix || clean.startsWith(`${prefix}/`)) && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best?.[1] ?? null;
}

const ACTIONS: Action[] = ["view", "create", "edit", "delete"];
export type Grants = Map<MenuName, Set<Action>>;

/** `"read"` for guests (the guest token is read-only), otherwise the granted menus. */
export type Access = "read" | Grants;

interface GrantedMenu {
  menuName?: string;
  permissions?: unknown;
  permissionsKey?: unknown;
  isSelected?: boolean;
  children?: GrantedMenu[];
}

function readPermissions(node: GrantedMenu): Action[] {
  const raw = (Array.isArray(node.permissions) ? node.permissions : node.permissionsKey) as unknown[] | undefined;
  const list: Action[] = [];
  for (const entry of raw ?? []) {
    // Flat lists are strings; tree nodes are `{ permission, isSelected }`.
    const value =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object" && (entry as { isSelected?: boolean }).isSelected !== false
          ? String((entry as { permission?: string }).permission ?? "")
          : "";
    // `rootaccess` is only a marker the API puts on every top-level menu, granted
    // or not — it gives nothing. Only the four action keys count.
    const name = value.toLowerCase();
    if ((ACTIONS as string[]).includes(name)) list.push(name as Action);
  }
  return list;
}

/** The grants a stored session carries. Exported for tests. */
export function accessOf(stored: StoredSession | null): Access {
  if (!stored) return new Map();
  if (stored.user.role === "Guest") return "read";
  const grants: Grants = new Map();
  const visit = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes as GrantedMenu[]) {
      const menu = menuNamed(node.menuName);
      if (menu && node.isSelected !== false) {
        const set = grants.get(menu) ?? new Set<Action>();
        for (const action of readPermissions(node)) set.add(action);
        if (set.size) grants.set(menu, set);
      }
      visit(node.children);
    }
  };
  visit((stored.tokens as { userMenu?: unknown }).userMenu);
  return grants;
}

/** The signed-in user's grants, recomputed whenever the session changes (sign-in, token refresh). */
export const access = createStore<Access>(accessOf(session.get()));
session.subscribe(() => access.set(accessOf(session.get())));

/** Screens that need more than `view` to open. The POS terminal only raises invoices. */
const ROUTE_ACTIONS: [path: string, action: Action][] = [["/pos", "create"]];

/** The action a URL path needs on its menu: `create` for `…/new` and the POS, `edit` for `…/edit`, else `view`. */
export function actionForPath(url: string): Action {
  const path = (url.split(/[?#]/)[0] || "/").replace(/\/+$/, "").toLowerCase() || "/";
  if (path.endsWith("/new")) return "create";
  if (path.endsWith("/edit")) return "edit";
  return ROUTE_ACTIONS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ?? "view";
}

/**
 * Whether these grants open a URL: `view` on its menu plus whatever the screen
 * itself needs (`actionForPath`). The route guard, sidebar, command palette and
 * in-page links all use this one rule.
 */
export function mayOpenPath(current: Access, url: string): boolean {
  const menu = menuForPath(url);
  if (!allows(current, menu, "view")) return false;
  const action = actionForPath(url);
  return action === "view" || allows(current, menu, action);
}

/** Pure check against a given access value; `can()` reads the live one. */
export function allows(current: Access, menu: MenuName | null, action: Action = "view"): boolean {
  if (!menu) return true;
  if (current === "read") return action === "view";
  if (current.get(menu)?.has(action)) return true;
  // A parent screen (a report or ledger) is viewable when any of its children is.
  if (action === "view" && MENUS[menu] === null) {
    for (const [granted, actions] of current) if (MENUS[granted] === menu && actions.has("view")) return true;
  }
  return false;
}

export function can(menu: MenuName | string | null, action: Action = "view"): boolean {
  const resolved = typeof menu === "string" ? menuNamed(menu) : menu;
  if (typeof menu === "string" && !resolved) return true; // not a registered menu: the API does not guard it
  return allows(access.get(), resolved, action);
}

export const canOpen = (path: string) => can(menuForPath(path), "view");

/** The menu of the screen on display; the shell keeps it in step with the router. */
export const activeMenu = createStore<MenuName | null>(null);

/**
 * The permission a write request needs, worked out the way the API does:
 * `POST /X` create, `PUT|PATCH /X/{id}` edit, `DELETE /X/{id}` delete, where `X`
 * names a registered menu. Anything else (searches, reports, sub-routes) is left
 * to the server.
 */
export function requiredFor(method: string, path: string): { menu: MenuName; action: Action } | null {
  const [resource, ...rest] = path.replace(/^\/+/, "").split(/[?#]/)[0].split("/");
  const menu = menuNamed(resource);
  if (!menu) return null;
  const verb = method.toUpperCase();
  if (verb === "POST" && rest.length === 0) return { menu, action: "create" };
  if ((verb === "PUT" || verb === "PATCH") && rest.length === 1) return { menu, action: "edit" };
  if (verb === "DELETE" && rest.length === 1) return { menu, action: "delete" };
  return null;
}

/** True when the current session may send this request (guests are handled by the API layer). */
export function mayRequest(method: string, path: string): { menu: MenuName; action: Action } | null {
  const need = requiredFor(method, path);
  if (!need || session.get()?.user.role === "Guest") return null;
  return allows(access.get(), need.menu, need.action) ? null : need;
}
