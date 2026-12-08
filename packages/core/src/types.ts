import type { PaymentStatus } from './status';

/** The merchant's own UPI ID and display name. SettleUPI never holds money: it goes straight here. */
export interface Payee {
  vpa: string;
  name: string;
  /** Optional 4-digit merchant category code, only for registered merchant UPI IDs. */
  merchantCode?: string | null;
}

/** A payment request as the merchant (server side) sees it. Amounts are integer paise. */
export interface Payment {
  id: string;
  /** Unguessable public id used in `/pay/<slug>` links. */
  slug: string;
  /** Short human-readable reference, sent as the UPI note. */
  reference: string;
  amountPaise: number;
  currency: 'INR';
  /** Payee snapshot taken at creation, so changing settings never rewrites old links. */
  payeeVpa: string;
  payeeName: string;
  note: string | null;
  customerName: string | null;
  customerContact: string | null;
  status: PaymentStatus;
  utr: string | null;
  payerName: string | null;
  rejectReason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  metadata: Record<string, unknown>;
}

/** What a payer may see. No internal id, no customer contact, no metadata. */
export interface PublicPayment {
  slug: string;
  reference: string;
  amountPaise: number;
  currency: 'INR';
  payeeName: string;
  payeeVpa: string;
  note: string | null;
  status: PaymentStatus;
  expiresAt: string | null;
  upiUri: string;
  /** True once a UTR has been submitted. The UTR itself is never shown back. */
  utrSubmitted: boolean;
  createdAt: string;
}

export interface CreatePaymentInput {
  amountPaise: number;
  note?: string | null;
  customerName?: string | null;
  customerContact?: string | null;
  /** Minutes until an unpaid link expires. 0 or null = never. */
  expiresInMinutes?: number | null;
  metadata?: Record<string, unknown>;
}

export interface SubmitUtrInput {
  utr: string;
  payerName?: string | null;
}

export type PaymentEventType =
  'created' | 'utr_submitted' | 'approved' | 'rejected' | 'cancelled' | 'expired' | 'reconciled';

export interface PaymentEvent {
  id: string;
  paymentId: string;
  type: PaymentEventType;
  /** 'payer', 'system', or the merchant user id passed by your auth middleware. */
  actor: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface PaymentWithEvents extends Payment {
  events: PaymentEvent[];
}

export interface ListPaymentsQuery {
  status?: PaymentStatus;
  /** Matches reference, UTR, customer name or note. */
  q?: string;
  limit?: number;
  /** Opaque cursor from the previous page's `nextCursor`. */
  cursor?: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Stats {
  counts: Record<PaymentStatus, number>;
  /** Sum of approved payments, in paise. */
  approvedPaise: number;
  /** Sum of payments waiting for the merchant to verify, in paise. */
  pendingVerificationPaise: number;
  /** Approved paise in the last 7 days, oldest day first, as [YYYY-MM-DD, paise]. */
  last7Days: Array<{ date: string; paise: number }>;
}
