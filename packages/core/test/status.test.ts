import { describe, expect, it } from 'vitest';
import {
  PAYMENT_STATUSES,
  STATUS_LABELS,
  assertTransition,
  canTransition,
  effectiveStatus,
  isExpired,
  isPaymentStatus,
  isTerminal,
  type PaymentStatus,
} from '../src';

describe('payment status machine', () => {
  const allowed: Array<[PaymentStatus, PaymentStatus]> = [
    ['created', 'submitted'],
    ['created', 'approved'],
    ['created', 'cancelled'],
    ['created', 'expired'],
    ['submitted', 'approved'],
    ['submitted', 'rejected'],
  ];

  it('allows exactly the documented transitions', () => {
    for (const from of PAYMENT_STATUSES) {
      for (const to of PAYMENT_STATUSES) {
        const expected = allowed.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from} → ${to}`).toBe(expected);
      }
    }
  });

  it('a submitted payment cannot be cancelled or expire — the payer may have paid', () => {
    expect(canTransition('submitted', 'cancelled')).toBe(false);
    expect(canTransition('submitted', 'expired')).toBe(false);
  });

  it('throws INVALID_TRANSITION with details', () => {
    try {
      assertTransition('approved', 'rejected');
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({
        code: 'INVALID_TRANSITION',
        status: 409,
        details: { from: 'approved', to: 'rejected' },
      });
    }
  });

  it('words the error with the right article', () => {
    expect(() => assertTransition('approved', 'rejected')).toThrow(
      'An approved payment cannot become rejected.',
    );
    expect(() => assertTransition('rejected', 'approved')).toThrow(
      'A rejected payment cannot become approved.',
    );
  });

  it('knows terminal states', () => {
    expect(PAYMENT_STATUSES.filter(isTerminal)).toEqual([
      'approved',
      'rejected',
      'cancelled',
      'expired',
    ]);
  });

  it('has a label for every status', () => {
    for (const s of PAYMENT_STATUSES) expect(STATUS_LABELS[s]).toBeTruthy();
    expect(isPaymentStatus('created')).toBe(true);
    expect(isPaymentStatus('paid')).toBe(false);
  });
});

describe('expiry', () => {
  const now = new Date('2026-01-01T12:00:00Z');

  it('expires only created payments past expiresAt', () => {
    expect(isExpired({ status: 'created', expiresAt: '2026-01-01T11:59:59Z' }, now)).toBe(true);
    expect(isExpired({ status: 'created', expiresAt: '2026-01-01T12:00:01Z' }, now)).toBe(false);
    expect(isExpired({ status: 'created', expiresAt: null }, now)).toBe(false);
    expect(isExpired({ status: 'submitted', expiresAt: '2020-01-01T00:00:00Z' }, now)).toBe(false);
    expect(isExpired({ status: 'created', expiresAt: 'not a date' }, now)).toBe(false);
  });

  it('reports the effective status', () => {
    expect(effectiveStatus({ status: 'created', expiresAt: '2025-01-01T00:00:00Z' }, now)).toBe(
      'expired',
    );
    expect(effectiveStatus({ status: 'approved', expiresAt: '2025-01-01T00:00:00Z' }, now)).toBe(
      'approved',
    );
  });
});
