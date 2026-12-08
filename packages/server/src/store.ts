import type { Payment, PaymentEvent, PaymentStatus, Stats } from '@settleupi/core';

/** Fields a state change may touch. `updatedAt` is always required. */
export interface PaymentPatch {
  status?: PaymentStatus;
  utr?: string | null;
  payerName?: string | null;
  rejectReason?: string | null;
  submittedAt?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
  updatedAt: string;
}

export interface ListFilter {
  status?: PaymentStatus;
  /** Case-insensitive substring over reference, UTR, customer name and note. */
  q?: string;
  /** Maximum rows to return. */
  limit: number;
  /** Return only rows strictly older than this (createdAt, id) position. */
  after?: { createdAt: string; id: string } | null;
}

/**
 * Storage contract. Implementations must make `insert` and `update` atomic (the payment
 * row and its event are written together) and enforce the two invariants the service
 * relies on:
 *
 * - `update` only applies when the row still has `expectedStatus` (optimistic
 *   concurrency); otherwise it throws `SettleUpiError('CONFLICT')`.
 * - A UTR may belong to at most one payment whose status is `submitted` or `approved`;
 *   violating that throws `SettleUpiError('UTR_ALREADY_USED')`.
 */
export interface UpiStore {
  /** Throws CONFLICT when the id, slug or reference already exists. */
  insert(payment: Payment, event: PaymentEvent): Promise<void>;
  getById(id: string): Promise<Payment | null>;
  getBySlug(slug: string): Promise<Payment | null>;
  /** Oldest first. */
  listEvents(paymentId: string): Promise<PaymentEvent[]>;
  /** Newest first, ordered by (createdAt, id) descending. */
  list(filter: ListFilter): Promise<Payment[]>;
  /** Throws NOT_FOUND for an unknown id, CONFLICT when the status is not `expectedStatus`. */
  update(
    id: string,
    expectedStatus: PaymentStatus,
    patch: PaymentPatch,
    event: PaymentEvent,
  ): Promise<Payment>;
  /**
   * Live payments (`submitted` or `approved`, the statuses that hold a UTR exclusively)
   * whose UTR is in the list.
   */
  findLiveByUtrs(utrs: string[]): Promise<Payment[]>;
  /** `created` payments with `expiresAt <= now`, oldest deadline first. */
  findExpirable(now: string, limit: number): Promise<Payment[]>;
  stats(now: Date): Promise<Stats>;
}

/** Text form of the shared "does this payment match the search box" rule (memory store). */
export function matchesQuery(payment: Payment, q: string): boolean {
  const needle = q.toLowerCase();
  return [payment.reference, payment.utr, payment.customerName, payment.note].some(
    (field) => field !== null && field.toLowerCase().includes(needle),
  );
}

/** Newest first; id breaks ties so the order is total and cursors are stable. */
export function compareNewestFirst(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return 0;
}

const DAY_MS = 86_400_000;

/** Start (UTC midnight) of the oldest day shown in `Stats.last7Days`. */
export function last7DaysStart(now: Date): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(today - 6 * DAY_MS);
}

/** Fills in zero-paise days so charts always get exactly seven points, oldest first. */
export function buildLast7Days(now: Date, paiseByDate: Map<string, number>): Stats['last7Days'] {
  const start = last7DaysStart(now).getTime();
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start + i * DAY_MS).toISOString().slice(0, 10);
    return { date, paise: paiseByDate.get(date) ?? 0 };
  });
}

export function emptyCounts(): Stats['counts'] {
  return { created: 0, submitted: 0, approved: 0, rejected: 0, cancelled: 0, expired: 0 };
}
