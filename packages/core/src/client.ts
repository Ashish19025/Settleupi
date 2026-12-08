import { SettleUpiError, isSettleUpiErrorCode } from './errors';
import type { ReconcileReport } from './reconcile';
import type { ParsedStatement } from './statement';
import type {
  CreatePaymentInput,
  ListPaymentsQuery,
  Page,
  Payment,
  PaymentWithEvents,
  PublicPayment,
  Stats,
  SubmitUtrInput,
} from './types';

/**
 * Typed HTTP client for a server that mounts `createUpiRouter` from `@settleupi/server`.
 * Works in browsers, React Native and Node 18+ (anything with `fetch`).
 */

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface UpiClientOptions {
  /** Where the router is mounted, e.g. `https://shop.example.com/api/upi`. No trailing slash needed. */
  baseUrl: string;
  /** Defaults to the global `fetch`. */
  fetch?: FetchLike;
  /** Bearer token for merchant routes. Public payer routes never send it. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** Extra headers sent on every request. */
  headers?: Record<string, string>;
  /** Abort a request after this many milliseconds. Default 15000. */
  timeoutMs?: number;
}

export interface ReconcileRequest {
  csv: string;
  /** When true, `matched` payments are approved. Default false = preview only. */
  apply?: boolean;
}

export interface ReconcileResponse extends ReconcileReport {
  applied: string[];
  columns: ParsedStatement['columns'];
  skipped: ParsedStatement['skipped'];
}

export interface UpiClient {
  /** Payer side — no auth. */
  getPublicPayment(slug: string): Promise<PublicPayment>;
  submitUtr(slug: string, input: SubmitUtrInput): Promise<PublicPayment>;
  qrSvgUrl(slug: string): string;

  /** Merchant side — sends the bearer token from `getToken`. */
  listPayments(query?: ListPaymentsQuery): Promise<Page<Payment>>;
  createPayment(input: CreatePaymentInput): Promise<Payment>;
  getPayment(id: string): Promise<PaymentWithEvents>;
  approvePayment(id: string): Promise<Payment>;
  rejectPayment(id: string, reason: string): Promise<Payment>;
  cancelPayment(id: string): Promise<Payment>;
  reconcile(request: ReconcileRequest): Promise<ReconcileResponse>;
  getStats(): Promise<Stats>;
}

export function createUpiClient(options: UpiClientOptions): UpiClient {
  const base = options.baseUrl.replace(/\/+$/, '');
  const doFetch: FetchLike | undefined =
    options.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) {
    throw new SettleUpiError(
      'INTERNAL_ERROR',
      'No fetch available. Pass `fetch` to createUpiClient.',
    );
  }
  const timeoutMs = options.timeoutMs ?? 15_000;

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    auth = false,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && options.getToken) {
      const token = await options.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let response: Response;
    try {
      response = await doFetch!(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller?.signal,
      });
    } catch (err) {
      const aborted = (err as { name?: string })?.name === 'AbortError';
      throw new SettleUpiError(
        'NETWORK_ERROR',
        aborted ? 'The server took too long to answer.' : 'Could not reach the server.',
      );
    } finally {
      if (timer) clearTimeout(timer);
    }

    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }

    if (!response.ok) {
      const err = (
        json as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null
      )?.error;
      if (err && isSettleUpiErrorCode(err.code)) {
        throw new SettleUpiError(err.code, String(err.message ?? 'Request failed.'), err.details);
      }
      const code =
        response.status === 401
          ? 'UNAUTHORIZED'
          : response.status === 404
            ? 'NOT_FOUND'
            : response.status === 429
              ? 'RATE_LIMITED'
              : 'INTERNAL_ERROR';
      throw new SettleUpiError(code, `Request failed with status ${response.status}.`);
    }
    return json as T;
  }

  const enc = encodeURIComponent;

  return {
    getPublicPayment: (slug) => request('GET', `/public/payments/${enc(slug)}`),
    submitUtr: (slug, input) => request('POST', `/public/payments/${enc(slug)}/utr`, input),
    qrSvgUrl: (slug) => `${base}/public/payments/${enc(slug)}/qr.svg`,

    listPayments: (query = {}) => {
      const params = new URLSearchParams();
      if (query.status) params.set('status', query.status);
      if (query.q) params.set('q', query.q);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.cursor) params.set('cursor', query.cursor);
      const qs = params.toString();
      return request('GET', `/payments${qs ? `?${qs}` : ''}`, undefined, true);
    },
    createPayment: (input) => request('POST', '/payments', input, true),
    getPayment: (id) => request('GET', `/payments/${enc(id)}`, undefined, true),
    approvePayment: (id) => request('POST', `/payments/${enc(id)}/approve`, {}, true),
    rejectPayment: (id, reason) => request('POST', `/payments/${enc(id)}/reject`, { reason }, true),
    cancelPayment: (id) => request('POST', `/payments/${enc(id)}/cancel`, {}, true),
    reconcile: (req) => request('POST', '/reconcile', req, true),
    getStats: () => request('GET', '/stats', undefined, true),
  };
}
