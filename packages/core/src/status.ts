import { SettleUpiError } from './errors';

/**
 * Payment lifecycle.
 *
 *   created ──(payer submits UTR)──▶ submitted ──▶ approved
 *      │                                 └──────▶ rejected
 *      ├──(merchant confirms from bank)──────────▶ approved
 *      ├──(merchant)──▶ cancelled
 *      └──(time passes)──▶ expired
 *
 * Only the merchant can approve or reject. A payer's UTR is a claim, not proof:
 * the merchant (or reconciliation against a bank statement) confirms the money arrived.
 */
export const PAYMENT_STATUSES = [
  'created',
  'submitted',
  'approved',
  'rejected',
  'cancelled',
  'expired',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  created: ['submitted', 'approved', 'cancelled', 'expired'],
  submitted: ['approved', 'rejected'],
  approved: [],
  rejected: [],
  cancelled: [],
  expired: [],
};

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransition(from, to)) {
    // "An approved/expired payment", "A created/submitted payment".
    const article = /^[aeiou]/.test(from) ? 'An' : 'A';
    throw new SettleUpiError(
      'INVALID_TRANSITION',
      `${article} ${from} payment cannot become ${to}.`,
      {
        from,
        to,
      },
    );
  }
}

export function isTerminal(status: PaymentStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export interface ExpirableLike {
  status: PaymentStatus;
  expiresAt: string | null;
}

/** Only an unpaid (`created`) payment expires. A submitted UTR is never thrown away by a timer. */
export function isExpired(payment: ExpirableLike, now: Date = new Date()): boolean {
  if (payment.status !== 'created' || !payment.expiresAt) return false;
  const at = Date.parse(payment.expiresAt);
  return Number.isFinite(at) && at <= now.getTime();
}

/** The status to show: `created` past its expiry reads as `expired` even before a sweeper runs. */
export function effectiveStatus(payment: ExpirableLike, now: Date = new Date()): PaymentStatus {
  return isExpired(payment, now) ? 'expired' : payment.status;
}

/** Plain-language label for each status, for UIs. */
export const STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = {
  created: 'Awaiting payment',
  submitted: 'Payment to verify',
  approved: 'Paid',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
