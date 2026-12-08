import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SettleUpiError } from '@settleupi/core';
import { UpiCollect } from '../src/collect';
import { migrate } from '../src/migrate';
import { PostgresStore } from '../src/postgres-store';
import { PAYEE, nextUtr } from './helpers';
import { storeContract } from './store-contract';

// Runs only when DATABASE_URL points at a throwaway Postgres (see README "Testing").
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('PostgreSQL', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 10 });
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE settleupi_payments CASCADE');
  });

  it('migrate is idempotent and concurrency-safe', async () => {
    expect(await migrate(pool)).toEqual([]);
    const results = await Promise.all([migrate(pool), migrate(pool), migrate(pool)]);
    expect(results.flat()).toEqual([]);
    const { rows } = await pool.query('SELECT name FROM settleupi_migrations');
    expect(rows.map((r) => r.name)).toContain('server/001_init.sql');
  });

  it('CHECK constraints reject bad status and amounts', async () => {
    const base = `INSERT INTO settleupi_payments (id, slug, reference, amount_paise, payee_vpa, payee_name, status, created_at, updated_at)
      VALUES ($1, $1, $1, $2, 'a@b', 'n', $3, now(), now())`;
    await expect(pool.query(base, ['c1', 100, 'bogus'])).rejects.toThrow();
    await expect(pool.query(base, ['c2', 0, 'created'])).rejects.toThrow();
  });

  storeContract('PostgresStore', async () => {
    await pool.query('TRUNCATE settleupi_payments CASCADE');
    return new PostgresStore(pool);
  });

  describe('concurrency', () => {
    it('two parallel approvals: exactly one wins', async () => {
      const collect = new UpiCollect({ store: new PostgresStore(pool), payee: PAYEE });
      const p = await collect.createPayment({ amountPaise: 10_000 }, 'm1');
      const results = await Promise.allSettled([
        collect.approve(p.id, 'a'),
        collect.approve(p.id, 'b'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failure = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(failure.reason).toBeInstanceOf(SettleUpiError);
      expect(['INVALID_TRANSITION', 'CONFLICT']).toContain(failure.reason.code);
      const { events } = await collect.getPayment(p.id);
      expect(events.filter((e) => e.type === 'approved')).toHaveLength(1);
    });

    it('two payments submitting the same UTR in parallel: one fails', async () => {
      const collect = new UpiCollect({ store: new PostgresStore(pool), payee: PAYEE });
      const a = await collect.createPayment({ amountPaise: 10_000 }, 'm1');
      const b = await collect.createPayment({ amountPaise: 10_000 }, 'm1');
      const utr = nextUtr();
      const results = await Promise.allSettled([
        collect.submitUtr(a.slug, { utr }),
        collect.submitUtr(b.slug, { utr }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failure = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(failure.reason.code).toBe('UTR_ALREADY_USED');
    });
  });
});
