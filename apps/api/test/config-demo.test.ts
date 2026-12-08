import { MemoryStore, UpiCollect } from '@settleupi/server';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';
import { DEMO_PAYEE, seedDemoData } from '../src/demo-data';

const good = {
  ADMIN_PASSWORD: 'longenough',
  SESSION_SECRET: 's'.repeat(32),
};

describe('loadConfig', () => {
  it('accepts a minimal environment and applies defaults', () => {
    const c = loadConfig(good);
    expect(c).toMatchObject({ port: 4000, trustProxy: false, corsOrigins: [], databaseUrl: null });
    expect(c.payeeVpa).toContain('@');
  });

  it('parses optional values', () => {
    const c = loadConfig({
      ...good,
      DATABASE_URL: 'postgres://u:p@h/db',
      PORT: '8080',
      CORS_ORIGIN: 'https://a.example.com, http://localhost:5173',
      TRUST_PROXY: '1',
      PAYEE_VPA: 'Shop@okaxis',
    });
    expect(c).toMatchObject({
      port: 8080,
      trustProxy: 1,
      corsOrigins: ['https://a.example.com', 'http://localhost:5173'],
      payeeVpa: 'shop@okaxis',
    });
    expect(loadConfig({ ...good, TRUST_PROXY: 'true' }).trustProxy).toBe(1);
  });

  it('reports every problem at once, without echoing secret values', () => {
    const env = {
      ADMIN_PASSWORD: 'short',
      SESSION_SECRET: 'tooshortsecret',
      PORT: 'abc',
      PAYEE_VPA: 'bad',
    };
    let error: ConfigError | undefined;
    try {
      loadConfig(env, { requireDatabase: true });
    } catch (e) {
      error = e as ConfigError;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect(error!.problems).toHaveLength(5);
    expect(error!.message).toContain('ADMIN_PASSWORD');
    expect(error!.message).toContain('SESSION_SECRET');
    expect(error!.message).toContain('DATABASE_URL');
    expect(error!.message).not.toContain('tooshortsecret');
  });

  it('rejects bad CORS origins', () => {
    expect(() => loadConfig({ ...good, CORS_ORIGIN: 'not a url' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...good, CORS_ORIGIN: 'https://a.example.com/path' })).toThrow(
      ConfigError,
    );
  });
});

describe('seedDemoData', () => {
  it('creates payments in every state and a statement that reconciles some of them', async () => {
    const store = new MemoryStore();
    const { created, csv } = await seedDemoData(store, new Date('2026-03-10T12:00:00Z'));
    expect(created).toBe(13);

    const collect = new UpiCollect({
      store,
      payee: DEMO_PAYEE,
      now: () => new Date('2026-03-10T12:00:00Z'),
    });
    const stats = await collect.stats();
    expect(stats.counts).toEqual({
      created: 2,
      submitted: 4,
      approved: 4,
      rejected: 1,
      cancelled: 1,
      expired: 1,
    });
    expect(stats.approvedPaise).toBe((1499 + 349 + 2500 + 799) * 100);

    const preview = await collect.reconcile(csv, { actor: 'admin' });
    expect(preview.summary).toMatchObject({
      matched: 2,
      amountMismatch: 1,
      notFound: 1,
      unmatchedCredits: 1,
      alreadyApproved: 0,
    });
    const applied = await collect.reconcile(csv, { actor: 'admin', apply: true });
    expect(applied.applied).toHaveLength(2);
    // Uploading the same statement again: the two credits are now "already approved".
    const again = await collect.reconcile(csv, { actor: 'admin' });
    expect(again.summary).toMatchObject({ matched: 0, alreadyApproved: 2, unmatchedCredits: 1 });
  });

  it('refuses to seed twice', async () => {
    const store = new MemoryStore();
    await seedDemoData(store);
    await expect(seedDemoData(store)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
