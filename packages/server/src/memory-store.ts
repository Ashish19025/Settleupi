import { SettleUpiError } from '@settleupi/core';
import type { Payment, PaymentEvent, PaymentStatus, Stats } from '@settleupi/core';
import {
  buildLast7Days,
  compareNewestFirst,
  emptyCounts,
  last7DaysStart,
  matchesQuery,
  type ListFilter,
  type PaymentPatch,
  type UpiStore,
} from './store';

const clone = <T>(value: T): T => structuredClone(value);

const isLive = (status: PaymentStatus): boolean => status === 'submitted' || status === 'approved';

/**
 * In-memory store for tests, demos and prototypes. Data disappears on restart.
 *
 * Every method runs its check-and-write synchronously (no `await` in between), which is
 * what makes the UTR-uniqueness and status checks atomic in a single-threaded runtime.
 */
export class MemoryStore implements UpiStore {
  private readonly payments = new Map<string, Payment>();
  private readonly events = new Map<string, PaymentEvent[]>();

  async insert(payment: Payment, event: PaymentEvent): Promise<void> {
    for (const existing of this.payments.values()) {
      if (existing.id === payment.id)
        throw new SettleUpiError('CONFLICT', 'Payment id already exists.');
      if (existing.slug === payment.slug) {
        throw new SettleUpiError('CONFLICT', 'Payment slug already exists.', { field: 'slug' });
      }
      if (existing.reference === payment.reference) {
        throw new SettleUpiError('CONFLICT', 'Payment reference already exists.', {
          field: 'reference',
        });
      }
    }
    this.assertUtrFree(payment.id, payment.status, payment.utr);
    this.payments.set(payment.id, clone(payment));
    this.events.set(payment.id, [clone(event)]);
  }

  async getById(id: string): Promise<Payment | null> {
    const found = this.payments.get(id);
    return found ? clone(found) : null;
  }

  async getBySlug(slug: string): Promise<Payment | null> {
    for (const payment of this.payments.values()) {
      if (payment.slug === slug) return clone(payment);
    }
    return null;
  }

  async listEvents(paymentId: string): Promise<PaymentEvent[]> {
    return clone(this.events.get(paymentId) ?? []);
  }

  async list(filter: ListFilter): Promise<Payment[]> {
    const { after } = filter;
    return [...this.payments.values()]
      .filter((p) => !filter.status || p.status === filter.status)
      .filter((p) => !filter.q || matchesQuery(p, filter.q))
      .filter((p) => !after || compareNewestFirst(p, after) > 0)
      .sort(compareNewestFirst)
      .slice(0, filter.limit)
      .map(clone);
  }

  async update(
    id: string,
    expectedStatus: PaymentStatus,
    patch: PaymentPatch,
    event: PaymentEvent,
  ): Promise<Payment> {
    const current = this.payments.get(id);
    if (!current) throw new SettleUpiError('NOT_FOUND', 'Payment not found.');
    if (current.status !== expectedStatus) {
      throw new SettleUpiError(
        'CONFLICT',
        'The payment was changed by someone else. Reload and retry.',
      );
    }
    const next: Payment = { ...current, ...patch };
    this.assertUtrFree(id, next.status, next.utr);
    this.payments.set(id, next);
    this.events.get(id)?.push(clone(event));
    return clone(next);
  }

  async findLiveByUtrs(utrs: string[]): Promise<Payment[]> {
    const wanted = new Set(utrs);
    return [...this.payments.values()]
      .filter(
        (p) =>
          (p.status === 'submitted' || p.status === 'approved') &&
          p.utr !== null &&
          wanted.has(p.utr),
      )
      .map(clone);
  }

  async findExpirable(now: string, limit: number): Promise<Payment[]> {
    return [...this.payments.values()]
      .filter((p) => p.status === 'created' && p.expiresAt !== null && p.expiresAt <= now)
      .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''))
      .slice(0, limit)
      .map(clone);
  }

  async stats(now: Date): Promise<Stats> {
    const counts = emptyCounts();
    let approvedPaise = 0;
    let pendingVerificationPaise = 0;
    const byDate = new Map<string, number>();
    const from = last7DaysStart(now).toISOString();
    for (const p of this.payments.values()) {
      counts[p.status] += 1;
      if (p.status === 'approved') {
        approvedPaise += p.amountPaise;
        if (p.decidedAt && p.decidedAt >= from) {
          const day = p.decidedAt.slice(0, 10);
          byDate.set(day, (byDate.get(day) ?? 0) + p.amountPaise);
        }
      }
      if (p.status === 'submitted') pendingVerificationPaise += p.amountPaise;
    }
    return {
      counts,
      approvedPaise,
      pendingVerificationPaise,
      last7Days: buildLast7Days(now, byDate),
    };
  }

  private assertUtrFree(selfId: string, status: PaymentStatus, utr: string | null): void {
    if (utr === null || !isLive(status)) return;
    for (const other of this.payments.values()) {
      if (other.id !== selfId && other.utr === utr && isLive(other.status)) {
        throw new SettleUpiError(
          'UTR_ALREADY_USED',
          'This UTR has already been used for another payment.',
        );
      }
    }
  }
}
