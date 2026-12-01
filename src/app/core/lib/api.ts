import { config } from "./config";
import { isBackgroundRefresh } from "./live-refresh";
import type { ApiEnvelope, Id } from "./models";
import { mayRequest } from "./permissions";
import { currentToken, session } from "./session";
import { createStore } from "./store";
import { toast } from "./toast";
import { noteResponse } from "./connection";
import { expiresSoon, expireSession, renewSession } from "./token-refresh";

type ParamValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, ParamValue>;
  /** Suppress the automatic error toast; the caller reports the failure itself. */
  silent?: boolean;
}

/** Number of HTTP calls in flight, used by the top progress bar. */
export const inFlight = createStore(0);

const ANONYMOUS = ["Authentication/Login", "Authentication/guest-token", "Authentication/refresh-token"];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Already explained to the user (e.g. by the "session expired" notice); not toasted again. */
  quiet = false;

  /** A 404 with no body means the route itself is not deployed, not a missing record. */
  get missingEndpoint(): boolean {
    return this.status === 404 && (this.body === undefined || this.body === null || this.body === "");
  }
}

/** The API's error envelope: `{ success: false, message, errorCode, details }`. */
interface ErrorBody {
  message?: string;
  title?: string;
  details?: string | string[] | null;
  errorCode?: string;
  errors?: Record<string, string[]> | string[];
}

/** Most endpoints answer `{ data, success, message }`; a few answer the bare payload. */
function unwrap<T>(body: unknown): T {
  if (body && typeof body === "object" && "data" in (body as ApiEnvelope<T>)) {
    return (body as ApiEnvelope<T>).data as T;
  }
  return body as T;
}

/** The specific reason in an error body: `details` first, then validation lists. */
function detailOf(body: ErrorBody | null): string {
  if (!body) return "";
  const details = Array.isArray(body.details) ? body.details.filter(Boolean).join(" ") : body.details?.trim();
  if (details) return details;
  if (body.errors) {
    const list = Array.isArray(body.errors) ? body.errors : Object.values(body.errors).flat();
    return list.filter(Boolean).join(" ");
  }
  return "";
}

function describe(status: number, body: unknown, route: string): string {
  if (status === 0) return "Cannot reach the server. Check your connection and that the API is running.";
  if (typeof body === "string" && body.trim() && !body.trim().startsWith("<")) return body.trim();
  const error = body && typeof body === "object" ? (body as ErrorBody) : null;
  const detail = detailOf(error);
  if (status === 401) {
    if (/Authentication\/Login$/i.test(route)) return detail || "Incorrect username or password.";
    if (isGuest()) return "Guest sessions are read-only. Sign in with your account to make changes.";
    // "You are not allowed for this API." is a permission answer worth showing;
    // token faults (e.g. "IDX10223: Lifetime validation failed…") are not.
    if (/not allowed/i.test(detail)) return "You do not have permission to do that.";
    return "Your session has expired. Please sign in again.";
  }
  if (status === 403) return detail || "You do not have permission to do that.";
  if (status === 404 && !error) return `This feature is not available on the server yet (${route}).`;
  // The server's wording when the body cannot be read at all — usually an empty required picker.
  if (/^the request field is required/i.test(detail)) {
    return "Some required details are missing. Fill in every field marked *, including the pickers.";
  }
  // "Validation failed" alone says nothing; the detail names the field.
  if (detail) return detail;
  if (error?.message) return error.message;
  if (status === 404) return "The requested record no longer exists.";
  return error?.title ?? `Request failed (${status}).`;
}

/** True for the read-only session handed out by `Authentication/guest-token`. */
export function isGuest(): boolean {
  return session.get()?.user.role === "Guest";
}

/** 401s that mean the token itself is bad, as opposed to "not allowed for this API". */
function tokenRejected(body: unknown): boolean {
  const text = JSON.stringify(body ?? "").toLowerCase();
  return !text.includes("not allowed");
}

function buildUrl(path: string, query?: Record<string, ParamValue>): string {
  const url = `${config.apiBaseUrl}/${path.replace(/^\/+/, "")}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${url}?${text}` : url;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Reads that are safe to share: a list or report asked for twice at once is fetched once. */
const shared = new Map<string, Promise<unknown>>();
const isRead = (method: string, path: string) =>
  method === "GET" || (method === "POST" && /\/(Search|Ledger|Balance|CustomerBalance|SupplierBalance)$/.test(path));

/**
 * The transport every screen goes through. It owns the base URL, the bearer
 * token, the response envelope, the progress counter and error reporting —
 * what the Angular interceptor chain used to do.
 */
export function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  // A poll is not something the user asked for: a failure leaves the screen as it
  // was rather than raising a toast every 30 seconds while the server is down.
  if (isBackgroundRefresh()) options = { ...options, silent: true };
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  // The API checks a menu permission on every write; refuse here what it would refuse,
  // without the round trip, and say which permission is missing.
  const denied = mayRequest(method, path);
  if (denied) {
    const failure = new ApiError(403, `You do not have ${denied.action} permission on ${denied.menu}.`, null);
    if (!options.silent) report(failure);
    return Promise.reject(failure);
  }
  if (isForm || !isRead(method, path)) return send<T>(method, path, options, isForm);

  // Identical reads in flight together (a screen and the lookup cache asking for
  // the same list on load) share one round trip. Errors are still reported per caller.
  const key = `${method} ${buildUrl(path, options.query)} ${JSON.stringify(options.body ?? null)}`;
  let pending = shared.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = send<T>(method, path, { ...options, silent: true }, false).finally(() => shared.delete(key));
    shared.set(key, pending);
  }
  return pending.catch((failure: unknown) => {
    if (!options.silent && failure instanceof ApiError) report(failure);
    throw failure;
  });
}

function report(failure: ApiError): void {
  if (failure.quiet) return;
  toast.error(failure.missingEndpoint ? "Not available yet" : "Request failed", failure.message);
}

async function send<T>(method: string, path: string, options: RequestOptions, isForm: boolean, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  const anonymous = ANONYMOUS.some((route) => path.includes(route));
  // Renew ahead of time rather than spend a round trip on a certain 401.
  if (!anonymous && !retried && session.get() && !isGuest() && expiresSoon()) await renewSession();
  const token = currentToken();
  if (token && !anonymous) {
    headers.Authorization = `Bearer ${token}`;
  }

  const route = `${method} ${path.replace(/^\/+/, "")}`;
  inFlight.set((n) => n + 1);
  try {
    let response: Response;
    try {
      response = await fetch(buildUrl(path, options.query), {
        method,
        headers,
        body:
          options.body === undefined
            ? undefined
            : isForm
              ? (options.body as FormData)
              : JSON.stringify(options.body),
      });
    } catch {
      noteResponse(0);
      throw new ApiError(0, describe(0, null, route), null);
    }
    noteResponse(response.status);

    const body = await readBody(response);
    if (!response.ok) {
      throw new ApiError(response.status, describe(response.status, body, route), body);
    }
    // A 200 can still carry `{ success: false, message, details }` from some endpoints.
    if (body && typeof body === "object" && (body as ApiEnvelope<T>).success === false) {
      throw new ApiError(response.status, describe(response.status, body, route), body);
    }
    return unwrap<T>(body);
  } catch (error) {
    const failure = error instanceof ApiError ? error : new ApiError(0, String(error), null);
    const sessionProblem = failure.status === 401 && !anonymous && !isGuest() && tokenRejected(failure.body);

    if (sessionProblem && session.get()) {
      // An expired token is renewed once and the request replayed; the user never sees it.
      const renewal = retried ? "rejected" : await renewSession();
      if (renewal === "renewed") return send<T>(method, path, options, isForm, true);
      if (renewal === "offline") {
        const offline = new ApiError(0, "Cannot reach the server to renew your session. Check your connection and try again.", null);
        if (!options.silent) {
          report(offline);
          offline.quiet = true;
        }
        throw offline;
      }
      // The server will not renew it: one "session expired" notice, not a raw token error per request.
      expireSession();
      failure.quiet = true;
      throw failure;
    }
    // Already signed out (another tab, or an earlier request): the shell is routing to sign-in.
    if (sessionProblem) {
      failure.quiet = true;
      throw failure;
    }

    if (!options.silent) report(failure);
    throw failure;
  } finally {
    inFlight.set((n) => Math.max(0, n - 1));
  }
}

export const api = {
  get: <T>(path: string, query?: Record<string, ParamValue>, silent?: boolean) =>
    request<T>("GET", path, { query, silent }),
  post: <T>(path: string, body: unknown = {}, query?: Record<string, ParamValue>, silent?: boolean) =>
    request<T>("POST", path, { body, query, silent }),
  put: <T>(path: string, body: unknown = {}) => request<T>("PUT", path, { body }),
  patch: <T>(path: string, body: unknown = {}) => request<T>("PATCH", path, { body }),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

/**
 * The CRUD shape every module in the collection repeats:
 * `POST /X` create, `POST /X/Search` list, `GET /X/{id}`, `PUT /X/{id}`, `DELETE /X/{id}`.
 */
export class CrudEndpoint<T, TFilter = Record<string, unknown>> {
  /** `adapt` maps one record from the API's field names to the model's. */
  constructor(
    readonly resource: string,
    private readonly adapt: (row: Record<string, unknown>) => T = (row) => row as T,
  ) {}

  private one = (row: unknown): T => (row && typeof row === "object" ? this.adapt(row as Record<string, unknown>) : (row as T));

  /** `silent` leaves error reporting to the caller, e.g. background lookup loads. */
  search(filter: TFilter | Record<string, unknown> = {}, silent = false): Promise<T[]> {
    return api
      .post<unknown>(`${this.resource}/Search`, filter, undefined, silent)
      .then((rows) => (Array.isArray(rows) ? rows.map(this.one) : []));
  }

  byId(id: Id): Promise<T> {
    return api.get<unknown>(`${this.resource}/${id}`).then(this.one);
  }

  create(payload: Partial<T> | Record<string, unknown>): Promise<T> {
    return api.post<unknown>(this.resource, payload).then(this.one);
  }

  update(id: Id, payload: Partial<T> | Record<string, unknown>): Promise<T> {
    return api.put<unknown>(`${this.resource}/${id}`, payload).then(this.one);
  }

  remove(id: Id): Promise<unknown> {
    return api.delete<unknown>(`${this.resource}/${id}`);
  }

  /** `GET /X/By.../{no}` lookups, e.g. `ByInvoiceNo`. */
  byDocumentNo(segment: string, documentNo: string): Promise<T> {
    return api.get<unknown>(`${this.resource}/${segment}/${encodeURIComponent(documentNo)}`).then(this.one);
  }
}
