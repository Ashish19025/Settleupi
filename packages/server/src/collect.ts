import {
  SettleUpiError,
  assertAmountPaise,
  assertTransition,
  assertUtr,
  buildUpiUri,
  effectiveStatus,
  generateReference,
  generateSlug,
  isPaymentStatus,
  isValidSlug,
  isExpired,
  parseStatementCsv,
  reconcile as reconcileStatement,
} from '@settleupi/core';
import type {
  CreatePaymentInput,
  ListPaymentsQuery,
  Page,
  Payee,
  Payment,
  PaymentEvent,
  PaymentEventType,
  PaymentStatus,
  PaymentWithEvents,
  PublicPayment,
  ReconcileResponse,
  Stats,
  SubmitUtrInput,
} from '@settleupi/core';
import { decodeCursor, encodeCursor } from './cursor';
import type { PaymentPatch, UpiStore } from './store';
import {
  LIMITS,
  assertActor,
  assertMetadata,
  invalid,
  isPlainObject,
  optionalText,
  parseExpiryMinutes,
  requiredText,
} from './validation';

export interface UpiCollectOptions {
  store: UpiStore;
  /** Where money goes. A function lets settings change at runtime; it is read on every create. */
  payee: Payee | (() => Payee | Promise<Payee>);
  /**
   * Minutes until an unpaid link expires. Default 2880 (48 h). `0` or `null` = never.
   * May be a function, read on each create, so a settings page can change it live.
   */
  defaultExpiryMinutes?: number | null | (() => number | null | Promise<number | null>);
  /** Up to 6 letters/digits at the start of each reference. Default `STL`. */
  referencePrefix?: string;
  /** Clock, injectable for tests. */
  now?: () => Date;
}

export interface ReconcileOptions {
  /** `true` approves every `matched` payment; default `false` previews only. */
  apply?: boolean;
  /** Recorded as the approver when `apply` is true. */
  actor: string;
}

/**
 * Where the payee's merchant category code is remembered. The snapshot on `Payment` only
 * has vpa and name, so the optional `mc` goes in metadata to keep old links stable too.
 */
export const MERCHANT_CODE_KEY = 'settleupi.merchantCode';

const DEFAULT_EXPIRY_MINUTES = 2880;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const EXPIRE_BATCH = 200;
const MAX_ID_LENGTH = 64;
const SLUG_RETRIES = 3;
const RECONCILE_QUEUE_CAP = 1000;

function notFound(): SettleUpiError {
  return new SettleUpiError('NOT_FOUND', 'Payment not found.');
}

/**
 * The service layer: all business rules live here, independent of HTTP and of the store.
 *
 * Lifecycle (enforced with core's `assertTransition`): created -> submitted -> approved |
 * rejected; created -> approved | cancelled | expired. Every change writes a
 * `PaymentEvent`. SettleUPI never verifies money itself: approval is a human decision or a
 * bank-statement match the merchant asked for.
 */
export class UpiCollect {
  private readonly store: UpiStore;
  private readonly payeeSource: UpiCollectOptions['payee'];
  private readonly defaultExpirySource: UpiCollectOptions['defaultExpiryMinutes'];
  private readonly referencePrefix: string;
  private readonly clock: () => Date;

  constructor(options: UpiCollectOptions) {
    this.store = options.store;
    this.payeeSource = options.payee;
    this.defaultExpirySource = options.defaultExpiryMinutes;
    // A fixed value is validated now; a function is validated each time it is read.
    if (typeof this.defaultExpirySource !== 'function') {
      parseExpiryMinutes(this.defaultExpirySource, DEFAULT_EXPIRY_MINUTES);
    }
    this.referencePrefix = options.referencePrefix ?? 'STL';
    // Fail at construction, not on the first request.
    generateReference(this.referencePrefix);
    this.clock = options.now ?? (() => new Date());
  }

  // ---------------------------------------------------------------- merchant: create/read

  async createPayment(input: CreatePaymentInput, actor: string): Promise<Payment> {
    const by = assertActor(actor);
    if (!isPlainObject(input)) throw invalid('Request body must be an object.');
    assertAmountPaise(input.amountPaise);
    const note = optionalText(input.note, 'note', LIMITS.note);
    const customerName = optionalText(input.customerName, 'customerName', LIMITS.customerName);
    const customerContact = optionalText(
      input.customerContact,
      'customerContact',
      LIMITS.customerContact,
    );
    const expiresIn = parseExpiryMinutes(input.expiresInMinutes, await this.defaultExpiry());
    const metadata = assertMetadata(input.metadata);
    delete metadata[MERCHANT_CODE_KEY]; // reserved: callers cannot spoof the payee's code

    const payee = await this.resolvePayee();
    const now = this.clock();
    const nowIso = now.toISOString();

    const base: Payment = {
      id: crypto.randomUUID(),
      slug: '',
      reference: '',
      amountPaise: input.amountPaise,
      currency: 'INR',
      payeeVpa: payee.vpa.trim().toLowerCase(),
      payeeName: payee.name.trim(),
      note,
      customerName,
      customerContact,
      status: 'created',
      utr: null,
      payerName: null,
      rejectReason: null,
      submittedAt: null,
      decidedAt: null,
      decidedBy: null,
      expiresAt: expiresIn ? new Date(now.getTime() + expiresIn * 60_000).toISOString() : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      metadata: payee.merchantCode
        ? { ...metadata, [MERCHANT_CODE_KEY]: payee.merchantCode }
        : metadata,
    };

    for (let attempt = 1; ; attempt += 1) {
      const payment: Payment = {
        ...base,
        slug: generateSlug(),
        reference: generateReference(this.referencePrefix),
      };
      // Throws VALIDATION_ERROR for a bad payee (UPI id/name) before anything is stored.
      this.upiUri(payment);
      try {
        await this.store.insert(
          payment,
          this.newEvent(payment.id, 'created', by, { amountPaise: payment.amountPaise }),
        );
        return payment;
      } catch (err) {
        // Slug/reference collisions are astronomically unlikely, but cheap to retry.
        if (err instanceof SettleUpiError && err.code === 'CONFLICT' && attempt < SLUG_RETRIES)
          continue;
        throw err;
      }
    }
  }

  async getPayment(id: string): Promise<PaymentWithEvents> {
    const payment = await this.load(id);
    return { ...payment, events: await this.store.listEvents(payment.id) };
  }

  async listPayments(query: ListPaymentsQuery = {}): Promise<Page<Payment>> {
    if (query.status !== undefined && !isPaymentStatus(query.status)) {
      throw invalid('status is not a valid payment status.', { field: 'status' });
    }
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw invalid(`limit must be a whole number between 1 and ${MAX_PAGE_SIZE}.`, {
        field: 'limit',
      });
    }
    const q = optionalText(query.q, 'q', LIMITS.search) ?? undefined;
    const after = query.cursor ? decodeCursor(query.cursor) : null;

    // Settle overdue links first so a "created" filter never returns a dead one.
    await this.expireStale();
    const rows = await this.store.list({ status: query.status, q, limit: limit + 1, after });
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor =
      rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null;
    return { items, nextCursor };
  }

  async stats(): Promise<Stats> {
    await this.expireStale();
    return this.store.stats(this.clock());
  }

  // ---------------------------------------------------------------- payer

  async getPublicPayment(slug: string): Promise<PublicPayment> {
    return this.publicView(await this.loadBySlug(slug));
  }

  /**
   * A payer's claim "I paid, here is my UTR". One submission per payment: a wrong UTR is
   * fixed by the merchant rejecting it and issuing a new link, never by the payer
   * retrying, which would let anyone brute-force a UTR that matches a bank statement.
   */
  async submitUtr(slug: string, input: SubmitUtrInput): Promise<PublicPayment> {
    const payment = await this.loadBySlug(slug);
    if (!isPlainObject(input)) throw invalid('Request body must be an object.');
    const utr = assertUtr(input.utr);
    const payerName = optionalText(input.payerName, 'payerName', LIMITS.payerName);

    if (payment.status === 'expired') {
      throw new SettleUpiError(
        'PAYMENT_EXPIRED',
        'This payment link has expired. Ask the merchant for a new one.',
      );
    }
    const at = this.clock().toISOString();
    const updated = await this.transition(payment, 'submitted', {
      patch: { utr, payerName, submittedAt: at },
      type: 'utr_submitted',
      actor: 'payer',
      data: { utr },
    });
    return this.publicView(updated);
  }

  // ---------------------------------------------------------------- merchant: decisions

  async approve(id: string, actor: string): Promise<Payment> {
    const by = assertActor(actor);
    const payment = await this.load(id);
    return this.transition(payment, 'approved', {
      patch: { decidedAt: this.clock().toISOString(), decidedBy: by },
      type: 'approved',
      actor: by,
    });
  }

  async reject(id: string, reason: string, actor: string): Promise<Payment> {
    const by = assertActor(actor);
    const text = requiredText(reason, 'reason', LIMITS.rejectReason);
    const payment = await this.load(id);
    return this.transition(payment, 'rejected', {
      patch: { rejectReason: text, decidedAt: this.clock().toISOString(), decidedBy: by },
      type: 'rejected',
      actor: by,
      data: { reason: text },
    });
  }

  async cancel(id: string, actor: string): Promise<Payment> {
    const by = assertActor(actor);
    const payment = await this.load(id);
    return this.transition(payment, 'cancelled', {
      patch: { decidedAt: this.clock().toISOString(), decidedBy: by },
      type: 'cancelled',
      actor: by,
    });
  }

  /**
   * Matches `submitted` payments against credits in a bank-statement CSV. Credits that
   * belong to payments approved earlier come back in `alreadyApproved`.
   *
   * With `apply: false` (the default) nothing changes: you get the report. With `apply:
   * true`, every `matched` payment (UTR found, exact amount) becomes `approved`, recording
   * ONE event of type `reconciled` (not a second `approved` event) whose data holds the
   * statement row. Payments someone else decided in the meantime are skipped silently and
   * are simply absent from `applied`.
   */
  async reconcile(csv: string, options: ReconcileOptions): Promise<ReconcileResponse> {
    const actor = assertActor(options.actor);
    if (typeof csv !== 'string') throw invalid('csv must be text.', { field: 'csv' });
    if (csv.length > LIMITS.csvChars) {
      throw invalid('The statement file is too large (limit 2 MB).', { field: 'csv' });
    }
    const statement = parseStatementCsv(csv);

    const candidates = new Set<string>();
    for (const line of statement.lines) {
      if (line.creditPaise > 0) for (const utr of line.utrCandidates) candidates.add(utr);
    }
    // Payments whose UTR appears on a credit line, found by index rather than a full scan.
    // Approved ones are included so their credits are reported as alreadyApproved rather
    // than as unmatched money when statements overlap...
    const hits = await this.store.findLiveByUtrs([...candidates]);
    // ...plus the rest of the (capped) submitted queue, so claims with no matching credit
    // are reported as not_found instead of silently missing from the result.
    const queue = await this.store.list({ status: 'submitted', limit: RECONCILE_QUEUE_CAP });
    const seen = new Set(hits.map((h) => h.id));
    const payments = [...hits, ...queue.filter((p) => !seen.has(p.id))];
    const report = reconcileStatement(payments, statement.lines);

    const applied: string[] = [];
    if (options.apply) {
      const byId = new Map(payments.map((p) => [p.id, p]));
      for (const result of report.results) {
        const payment = byId.get(result.paymentId);
        if (result.outcome !== 'matched' || !payment) continue;
        try {
          await this.transition(payment, 'approved', {
            patch: { decidedAt: this.clock().toISOString(), decidedBy: actor },
            type: 'reconciled',
            actor,
            data: {
              statementRow: result.line?.row ?? null,
              narration: result.line?.narration ?? null,
              creditPaise: result.line?.creditPaise ?? null,
            },
          });
          applied.push(payment.id);
        } catch (err) {
          if (
            !(err instanceof SettleUpiError) ||
            !['CONFLICT', 'INVALID_TRANSITION'].includes(err.code)
          ) {
            throw err;
          }
        }
      }
    }
    return { ...report, applied, columns: statement.columns, skipped: statement.skipped };
  }

  // ---------------------------------------------------------------- expiry

  /** Marks every overdue unpaid link `expired`. Returns how many changed. Run it on a timer. */
  async expireStale(): Promise<number> {
    let count = 0;
    for (;;) {
      const due = await this.store.findExpirable(this.clock().toISOString(), EXPIRE_BATCH);
      let progressed = 0;
      for (const payment of due) {
        const before = payment.status;
        const after = await this.expireIfDue(payment);
        if (before !== after.status) {
          count += 1;
          progressed += 1;
        }
      }
      // Stop when the batch was the last one, or nothing moved (another worker took them).
      if (due.length < EXPIRE_BATCH || progressed === 0) return count;
    }
  }

  // ---------------------------------------------------------------- views

  /** What a payer may see: no id, contact, metadata or UTR. */
  publicView(payment: Payment): PublicPayment {
    return {
      slug: payment.slug,
      reference: payment.reference,
      amountPaise: payment.amountPaise,
      currency: payment.currency,
      payeeName: payment.payeeName,
      payeeVpa: payment.payeeVpa,
      note: payment.note,
      status: effectiveStatus(payment, this.clock()),
      expiresAt: payment.expiresAt,
      upiUri: this.upiUri(payment),
      utrSubmitted: payment.utr !== null,
      createdAt: payment.createdAt,
    };
  }

  // ---------------------------------------------------------------- internals

  private upiUri(payment: Payment): string {
    const merchantCode = payment.metadata[MERCHANT_CODE_KEY];
    return buildUpiUri({
      payeeVpa: payment.payeeVpa,
      payeeName: payment.payeeName,
      amountPaise: payment.amountPaise,
      // The reference leads the note so it survives truncation and shows in bank narrations.
      note: [payment.reference, payment.note].filter(Boolean).join(' '),
      reference: payment.reference,
      merchantCode: typeof merchantCode === 'string' ? merchantCode : null,
    });
  }

  private async defaultExpiry(): Promise<number | null> {
    const source = this.defaultExpirySource;
    const value = typeof source === 'function' ? await source() : source;
    return parseExpiryMinutes(value, DEFAULT_EXPIRY_MINUTES);
  }

  private async resolvePayee(): Promise<Payee> {
    const payee =
      typeof this.payeeSource === 'function' ? await this.payeeSource() : this.payeeSource;
    if (!payee || typeof payee.vpa !== 'string' || typeof payee.name !== 'string') {
      throw new SettleUpiError('VALIDATION_ERROR', 'The payee UPI ID and name are not configured.');
    }
    return payee;
  }

  private newEvent(
    paymentId: string,
    type: PaymentEventType,
    actor: string,
    data: Record<string, unknown> = {},
  ): PaymentEvent {
    return {
      id: crypto.randomUUID(),
      paymentId,
      type,
      actor,
      data,
      createdAt: this.clock().toISOString(),
    };
  }

  /** Reads by id, settling expiry first. */
  private async load(id: string): Promise<Payment> {
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) throw notFound();
    const payment = await this.store.getById(id);
    if (!payment) throw notFound();
    return this.expireIfDue(payment);
  }

  private async loadBySlug(slug: string): Promise<Payment> {
    // Junk never reaches the database, and looks identical to an unknown link.
    if (!isValidSlug(slug)) throw notFound();
    const payment = await this.store.getBySlug(slug);
    if (!payment) throw notFound();
    return this.expireIfDue(payment);
  }

  /** Lazy expiry: persist `expired` the first time anyone touches an overdue link. */
  private async expireIfDue(payment: Payment): Promise<Payment> {
    if (!isExpired(payment, this.clock())) return payment;
    const at = this.clock().toISOString();
    try {
      return await this.store.update(
        payment.id,
        'created',
        { status: 'expired', updatedAt: at },
        this.newEvent(payment.id, 'expired', 'system', { expiresAt: payment.expiresAt }),
      );
    } catch (err) {
      // Someone paid, cancelled or expired it first; whatever it is now is the truth.
      if (err instanceof SettleUpiError && err.code === 'CONFLICT') {
        return (await this.store.getById(payment.id)) ?? payment;
      }
      throw err;
    }
  }

  private async transition(
    payment: Payment,
    to: PaymentStatus,
    change: {
      patch: Omit<PaymentPatch, 'status' | 'updatedAt'>;
      type: PaymentEventType;
      actor: string;
      data?: Record<string, unknown>;
    },
  ): Promise<Payment> {
    assertTransition(payment.status, to);
    const patch: PaymentPatch = {
      ...change.patch,
      status: to,
      updatedAt: this.clock().toISOString(),
    };
    try {
      return await this.store.update(
        payment.id,
        payment.status,
        patch,
        this.newEvent(payment.id, change.type, change.actor, change.data),
      );
    } catch (err) {
      if (err instanceof SettleUpiError && err.code === 'CONFLICT') {
        // Lost a race. Report the real reason (e.g. "an approved payment cannot become
        // approved") rather than a vague conflict, when the fresh state explains it.
        const fresh = await this.store.getById(payment.id);
        if (fresh) assertTransition(fresh.status, to);
      }
      throw err;
    }
  }
}

export function createUpiCollect(options: UpiCollectOptions): UpiCollect {
  return new UpiCollect(options);
}
