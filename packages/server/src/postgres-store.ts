import { SettleUpiError } from '@settleupi/core';
import type {
  Payment,
  PaymentEvent,
  PaymentEventType,
  PaymentStatus,
  Stats,
} from '@settleupi/core';
import type { Pool, PoolClient } from 'pg';
import { buildLast7Days, emptyCounts, last7DaysStart } from './store';
import type { ListFilter, PaymentPatch, UpiStore } from './store';

type Row = Record<string, unknown>;

const iso = (value: unknown): string => (value as Date).toISOString();
const isoOrNull = (value: unknown): string | null => (value === null ? null : iso(value));

function toPayment(row: Row): Payment {
  return {
    id: row.id as string,
    slug: row.slug as string,
    reference: row.reference as string,
    // BIGINT arrives as a string; every legal amount fits a safe integer (see assertAmountPaise).
    amountPaise: Number(row.amount_paise),
    currency: 'INR',
    payeeVpa: row.payee_vpa as string,
    payeeName: row.payee_name as string,
    note: row.note as string | null,
    customerName: row.customer_name as string | null,
    customerContact: row.customer_contact as string | null,
    status: row.status as PaymentStatus,
    utr: row.utr as string | null,
    payerName: row.payer_name as string | null,
    rejectReason: row.reject_reason as string | null,
    submittedAt: isoOrNull(row.submitted_at),
    decidedAt: isoOrNull(row.decided_at),
    decidedBy: row.decided_by as string | null,
    expiresAt: isoOrNull(row.expires_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    metadata: row.metadata as Record<string, unknown>,
  };
}

function toEvent(row: Row): PaymentEvent {
  return {
    id: row.id as string,
    paymentId: row.payment_id as string,
    type: row.type as PaymentEventType,
    actor: row.actor as string,
    data: row.data as Record<string, unknown>,
    createdAt: iso(row.created_at),
  };
}

/** Patch key -> column. A whitelist, so column names never come from caller input. */
const PATCH_COLUMNS: Readonly<Record<keyof PaymentPatch, string>> = {
  status: 'status',
  utr: 'utr',
  payerName: 'payer_name',
  rejectReason: 'reject_reason',
  submittedAt: 'submitted_at',
  decidedAt: 'decided_at',
  decidedBy: 'decided_by',
  updatedAt: 'updated_at',
};

const UTR_INDEX = 'settleupi_payments_utr_active';

function mapDbError(err: unknown): never {
  const e = err as { code?: string; constraint?: string };
  if (e?.code === '23505') {
    if (e.constraint === UTR_INDEX) {
      throw new SettleUpiError(
        'UTR_ALREADY_USED',
        'This UTR has already been used for another payment.',
      );
    }
    throw new SettleUpiError(
      'CONFLICT',
      'A payment with the same id, slug or reference already exists.',
      { constraint: e.constraint },
    );
  }
  throw err;
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const EVENT_INSERT = `INSERT INTO settleupi_payment_events (id, payment_id, type, actor, data, created_at)
  VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz)`;

function eventParams(event: PaymentEvent): unknown[] {
  return [
    event.id,
    event.paymentId,
    event.type,
    event.actor,
    JSON.stringify(event.data),
    event.createdAt,
  ];
}

/**
 * PostgreSQL storage. Run `migrate(pool)` first. All SQL is parameterised; the only
 * dynamic SQL is the UPDATE column list, built from the fixed `PATCH_COLUMNS` whitelist.
 */
export class PostgresStore implements UpiStore {
  constructor(private readonly pool: Pool) {}

  private async tx<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async insert(payment: Payment, event: PaymentEvent): Promise<void> {
    try {
      await this.tx(async (client) => {
        await client.query(
          `INSERT INTO settleupi_payments (
             id, slug, reference, amount_paise, currency, payee_vpa, payee_name, note,
             customer_name, customer_contact, status, utr, payer_name, reject_reason,
             submitted_at, decided_at, decided_by, expires_at, created_at, updated_at, metadata
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
                     $15::timestamptz,$16::timestamptz,$17,$18::timestamptz,
                     $19::timestamptz,$20::timestamptz,$21::jsonb)`,
          [
            payment.id,
            payment.slug,
            payment.reference,
            payment.amountPaise,
            payment.currency,
            payment.payeeVpa,
            payment.payeeName,
            payment.note,
            payment.customerName,
            payment.customerContact,
            payment.status,
            payment.utr,
            payment.payerName,
            payment.rejectReason,
            payment.submittedAt,
            payment.decidedAt,
            payment.decidedBy,
            payment.expiresAt,
            payment.createdAt,
            payment.updatedAt,
            JSON.stringify(payment.metadata),
          ],
        );
        await client.query(EVENT_INSERT, eventParams(event));
      });
    } catch (err) {
      mapDbError(err);
    }
  }

  async getById(id: string): Promise<Payment | null> {
    const { rows } = await this.pool.query('SELECT * FROM settleupi_payments WHERE id = $1', [id]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async getBySlug(slug: string): Promise<Payment | null> {
    const { rows } = await this.pool.query('SELECT * FROM settleupi_payments WHERE slug = $1', [
      slug,
    ]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async listEvents(paymentId: string): Promise<PaymentEvent[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM settleupi_payment_events WHERE payment_id = $1 ORDER BY seq',
      [paymentId],
    );
    return rows.map(toEvent);
  }

  async list(filter: ListFilter): Promise<Payment[]> {
    const like = filter.q ? `%${escapeLike(filter.q)}%` : null;
    const { rows } = await this.pool.query(
      `SELECT * FROM settleupi_payments
       WHERE ($1::text IS NULL OR status = $1)
         AND ($2::timestamptz IS NULL
              OR created_at < $2::timestamptz
              OR (created_at = $2::timestamptz AND id < $3::text))
         AND ($4::text IS NULL
              OR reference ILIKE $4 OR utr ILIKE $4
              OR customer_name ILIKE $4 OR note ILIKE $4)
       ORDER BY created_at DESC, id DESC
       LIMIT $5`,
      [
        filter.status ?? null,
        filter.after?.createdAt ?? null,
        filter.after?.id ?? null,
        like,
        filter.limit,
      ],
    );
    return rows.map(toPayment);
  }

  async update(
    id: string,
    expectedStatus: PaymentStatus,
    patch: PaymentPatch,
    event: PaymentEvent,
  ): Promise<Payment> {
    const sets: string[] = [];
    const params: unknown[] = [id, expectedStatus];
    for (const key of Object.keys(PATCH_COLUMNS) as Array<keyof PaymentPatch>) {
      if (patch[key] === undefined) continue;
      params.push(patch[key]);
      sets.push(`${PATCH_COLUMNS[key]} = $${params.length}`);
    }
    try {
      return await this.tx(async (client) => {
        // The WHERE on status is the optimistic lock: two concurrent approvals both read
        // "submitted", but only one UPDATE still matches once the other has committed.
        const { rows } = await client.query(
          `UPDATE settleupi_payments SET ${sets.join(', ')} WHERE id = $1 AND status = $2 RETURNING *`,
          params,
        );
        if (!rows[0]) {
          const exists = await client.query('SELECT 1 FROM settleupi_payments WHERE id = $1', [id]);
          if (exists.rowCount === 0) throw new SettleUpiError('NOT_FOUND', 'Payment not found.');
          throw new SettleUpiError(
            'CONFLICT',
            'The payment was changed by someone else. Reload and retry.',
          );
        }
        await client.query(EVENT_INSERT, eventParams(event));
        return toPayment(rows[0]);
      });
    } catch (err) {
      mapDbError(err);
    }
  }

  async findLiveByUtrs(utrs: string[]): Promise<Payment[]> {
    if (utrs.length === 0) return [];
    // Same predicate as the partial unique index settleupi_payments_utr_active, so it is used.
    const { rows } = await this.pool.query(
      `SELECT * FROM settleupi_payments
       WHERE status IN ('submitted', 'approved') AND utr = ANY($1::text[])`,
      [utrs],
    );
    return rows.map(toPayment);
  }

  async findExpirable(now: string, limit: number): Promise<Payment[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM settleupi_payments
       WHERE status = 'created' AND expires_at IS NOT NULL AND expires_at <= $1::timestamptz
       ORDER BY expires_at LIMIT $2`,
      [now, limit],
    );
    return rows.map(toPayment);
  }

  async stats(now: Date): Promise<Stats> {
    const counts = emptyCounts();
    let approvedPaise = 0;
    let pendingVerificationPaise = 0;
    const totals = await this.pool.query(
      `SELECT status, COUNT(*)::int AS n, COALESCE(SUM(amount_paise), 0)::text AS paise
       FROM settleupi_payments GROUP BY status`,
    );
    for (const row of totals.rows) {
      counts[row.status as PaymentStatus] = row.n as number;
      if (row.status === 'approved') approvedPaise = Number(row.paise);
      if (row.status === 'submitted') pendingVerificationPaise = Number(row.paise);
    }
    const daily = await this.pool.query(
      `SELECT to_char(decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              SUM(amount_paise)::text AS paise
       FROM settleupi_payments
       WHERE status = 'approved' AND decided_at >= $1::timestamptz
       GROUP BY day`,
      [last7DaysStart(now).toISOString()],
    );
    const byDate = new Map<string, number>(
      daily.rows.map((r) => [r.day as string, Number(r.paise)] as [string, number]),
    );
    return {
      counts,
      approvedPaise,
      pendingVerificationPaise,
      last7Days: buildLast7Days(now, byDate),
    };
  }
}
