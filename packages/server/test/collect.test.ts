import { SettleUpiError } from '@settleupi/core';
import { describe, expect, it } from 'vitest';
import { UpiCollect } from '../src/collect';
import { MemoryStore } from '../src/memory-store';
import { PAYEE, makeCollect, nextUtr } from './helpers';

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof SettleUpiError) return e.code;
    throw e;
  }
  return 'NO_ERROR';
}

describe('createPayment', () => {
  it('snapshots the payee and writes a created event', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 49_900, note: ' Order 7 ' }, 'merchant-1');
    expect(p).toMatchObject({
      status: 'created',
      payeeVpa: PAYEE.vpa,
      payeeName: PAYEE.name,
      note: 'Order 7',
    });
    expect(p.reference).toMatch(/^STL/);
    const full = await collect.getPayment(p.id);
    expect(full.events).toHaveLength(1);
    expect(full.events[0]).toMatchObject({ type: 'created', actor: 'merchant-1' });
  });

  it('keeps the old payee on old links when settings change', async () => {
    let payee = { vpa: 'old@okaxis', name: 'Old Shop' };
    const collect = new UpiCollect({ store: new MemoryStore(), payee: () => payee });
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    payee = { vpa: 'new@okaxis', name: 'New Shop' };
    const b = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect((await collect.getPayment(a.id)).payeeVpa).toBe('old@okaxis');
    expect(b.payeeVpa).toBe('new@okaxis');
  });

  it('applies default expiry, 0 = never, and custom minutes', async () => {
    const { collect, clock } = makeCollect();
    const d = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect(Date.parse(d.expiresAt!) - clock.now().getTime()).toBe(2880 * 60_000);
    const never = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 0 }, 'm');
    expect(never.expiresAt).toBeNull();
    const c = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 5 }, 'm');
    expect(Date.parse(c.expiresAt!) - clock.now().getTime()).toBe(5 * 60_000);
  });

  it.each([
    [{ amountPaise: 5 }],
    [{ amountPaise: 1.5 }],
    [{ amountPaise: '100' }],
    [{ amountPaise: 10_000, note: 5 }],
    [{ amountPaise: 10_000, note: 'x'.repeat(201) }],
    [{ amountPaise: 10_000, customerName: 'x'.repeat(101) }],
    [{ amountPaise: 10_000, expiresInMinutes: -1 }],
    [{ amountPaise: 10_000, expiresInMinutes: 1.5 }],
    [{ amountPaise: 10_000, metadata: 'nope' }],
    [{ amountPaise: 10_000, metadata: { big: 'x'.repeat(5000) } }],
  ])('rejects invalid input %j', async (input) => {
    const { collect } = makeCollect();
    expect(await code(collect.createPayment(input as never, 'm'))).toBe('VALIDATION_ERROR');
  });

  it('requires an actor and a valid payee', async () => {
    const { collect } = makeCollect();
    expect(await code(collect.createPayment({ amountPaise: 10_000 }, ''))).toBe('VALIDATION_ERROR');
    const bad = new UpiCollect({
      store: new MemoryStore(),
      payee: { vpa: 'not a vpa', name: 'X' },
    });
    expect(await code(bad.createPayment({ amountPaise: 10_000 }, 'm'))).toBe('VALIDATION_ERROR');
  });

  it('cannot spoof the reserved merchant-code metadata key', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment(
      { amountPaise: 10_000, metadata: { 'settleupi.merchantCode': '9999', a: 1 } },
      'm',
    );
    expect(p.metadata).toEqual({ a: 1 });
  });
});

describe('payer flow', () => {
  it('submits a UTR once and hides private fields in the public view', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment(
      { amountPaise: 10_000, customerContact: '+91 98765 43210', metadata: { secret: 1 } },
      'm',
    );
    const before = await collect.getPublicPayment(p.slug);
    expect(before.utrSubmitted).toBe(false);
    expect(before.upiUri).toContain('upi://pay?pa=asha.stores%40okaxis');
    const utr = nextUtr();
    const after = await collect.submitUtr(p.slug, {
      utr: ` ${utr.slice(0, 4)} ${utr.slice(4)} `,
      payerName: 'Ravi',
    });
    expect(after.status).toBe('submitted');
    expect(after.utrSubmitted).toBe(true);
    const text = JSON.stringify(after);
    for (const hidden of ['customerContact', '98765', 'metadata', 'secret', utr, '"utr"']) {
      expect(text).not.toContain(hidden);
    }
    expect(Object.keys(after)).not.toContain('id');
    const full = await collect.getPayment(p.id);
    expect(full).toMatchObject({ utr, payerName: 'Ravi', status: 'submitted' });
    expect(full.events.map((e) => [e.type, e.actor])).toEqual([
      ['created', 'm'],
      ['utr_submitted', 'payer'],
    ]);
  });

  it('allows only one submission per payment', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    await collect.submitUtr(p.slug, { utr: nextUtr() });
    expect(await code(collect.submitUtr(p.slug, { utr: nextUtr() }))).toBe('INVALID_TRANSITION');
  });

  it('refuses a UTR used by a submitted or approved payment, but not a rejected one', async () => {
    const { collect } = makeCollect();
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const b = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const c = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const utr = nextUtr();
    await collect.submitUtr(a.slug, { utr });
    expect(await code(collect.submitUtr(b.slug, { utr }))).toBe('UTR_ALREADY_USED');
    await collect.approve(a.id, 'm');
    expect(await code(collect.submitUtr(b.slug, { utr }))).toBe('UTR_ALREADY_USED');
    // A rejected claim frees its UTR.
    const utr2 = nextUtr();
    await collect.submitUtr(b.slug, { utr: utr2 });
    await collect.reject(b.id, 'not in bank', 'm');
    await collect.submitUtr(c.slug, { utr: utr2 });
  });

  it('validates the UTR, payer name and slug', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect(await code(collect.submitUtr(p.slug, { utr: '123' }))).toBe('VALIDATION_ERROR');
    expect(await code(collect.submitUtr(p.slug, { utr: '111111111111' }))).toBe('VALIDATION_ERROR');
    const longName = 'x'.repeat(81);
    expect(await code(collect.submitUtr(p.slug, { utr: nextUtr(), payerName: longName }))).toBe(
      'VALIDATION_ERROR',
    );
    expect(await code(collect.submitUtr('../etc', { utr: nextUtr() }))).toBe('NOT_FOUND');
    expect(await code(collect.getPublicPayment('abcdefgh'))).toBe('NOT_FOUND');
    expect(await code(collect.getPayment('missing'))).toBe('NOT_FOUND');
  });
});

describe('expiry', () => {
  it('expires lazily on read and persists an event', async () => {
    const { collect, clock } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 10 }, 'm');
    clock.advance(11);
    expect((await collect.getPublicPayment(p.slug)).status).toBe('expired');
    const full = await collect.getPayment(p.id);
    expect(full.status).toBe('expired');
    expect(full.events.filter((e) => e.type === 'expired')).toHaveLength(1);
    expect(full.events.at(-1)?.actor).toBe('system');
  });

  it('submitUtr on an expired payment throws PAYMENT_EXPIRED', async () => {
    const { collect, clock } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 10 }, 'm');
    clock.advance(10);
    expect(await code(collect.submitUtr(p.slug, { utr: nextUtr() }))).toBe('PAYMENT_EXPIRED');
    expect(await code(collect.approve(p.id, 'm'))).toBe('INVALID_TRANSITION');
  });

  it('never expires submitted payments; expireStale sweeps only overdue created ones', async () => {
    const { collect, clock } = makeCollect();
    const a = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 10 }, 'm');
    const b = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 10 }, 'm');
    await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 0 }, 'm');
    await collect.submitUtr(b.slug, { utr: nextUtr() });
    clock.advance(60);
    expect(await collect.expireStale()).toBe(1);
    expect(await collect.expireStale()).toBe(0);
    expect((await collect.getPayment(a.id)).status).toBe('expired');
    expect((await collect.getPayment(b.id)).status).toBe('submitted');
  });

  it('listing and stats settle overdue links first', async () => {
    const { collect, clock } = makeCollect();
    await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 1 }, 'm');
    clock.advance(5);
    expect((await collect.listPayments({ status: 'created' })).items).toHaveLength(0);
    expect((await collect.stats()).counts.expired).toBe(1);
  });
});

describe('merchant decisions', () => {
  it('approves a submitted payment, and straight from created', async () => {
    const { collect } = makeCollect();
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const b = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    await collect.submitUtr(a.slug, { utr: nextUtr() });
    const approved = await collect.approve(a.id, 'owner');
    expect(approved).toMatchObject({ status: 'approved', decidedBy: 'owner' });
    expect(approved.decidedAt).not.toBeNull();
    expect((await collect.approve(b.id, 'owner')).status).toBe('approved');
    const types = (await collect.getPayment(a.id)).events.map((e) => e.type);
    expect(types).toEqual(['created', 'utr_submitted', 'approved']);
  });

  it('reject needs a reason of 1-200 chars and only works on submitted payments', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect(await code(collect.reject(p.id, 'no', 'm'))).toBe('INVALID_TRANSITION');
    await collect.submitUtr(p.slug, { utr: nextUtr() });
    expect(await code(collect.reject(p.id, '   ', 'm'))).toBe('VALIDATION_ERROR');
    expect(await code(collect.reject(p.id, 'x'.repeat(201), 'm'))).toBe('VALIDATION_ERROR');
    const rejected = await collect.reject(p.id, ' amount not received ', 'm');
    expect(rejected).toMatchObject({ status: 'rejected', rejectReason: 'amount not received' });
    const last = (await collect.getPayment(p.id)).events.at(-1);
    expect(last).toMatchObject({ type: 'rejected', data: { reason: 'amount not received' } });
  });

  it('cancel works only from created; terminal states are final', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect((await collect.cancel(p.id, 'm')).status).toBe('cancelled');
    expect(await code(collect.approve(p.id, 'm'))).toBe('INVALID_TRANSITION');
    expect(await code(collect.cancel(p.id, 'm'))).toBe('INVALID_TRANSITION');
    const q = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    await collect.submitUtr(q.slug, { utr: nextUtr() });
    expect(await code(collect.cancel(q.id, 'm'))).toBe('INVALID_TRANSITION');
    await collect.approve(q.id, 'm');
    expect(await code(collect.reject(q.id, 'x', 'm'))).toBe('INVALID_TRANSITION');
  });

  it('parallel approvals: exactly one wins', async () => {
    const { collect } = makeCollect();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const r = await Promise.allSettled([collect.approve(p.id, 'a'), collect.approve(p.id, 'b')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('listPayments', () => {
  it('paginates newest first with opaque cursors', async () => {
    const { collect, clock } = makeCollect();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      clock.advance(1);
      ids.unshift((await collect.createPayment({ amountPaise: 10_000 + i * 100 }, 'm')).id);
    }
    const p1 = await collect.listPayments({ limit: 2 });
    expect(p1.items.map((p) => p.id)).toEqual(ids.slice(0, 2));
    expect(p1.nextCursor).toEqual(expect.any(String));
    const p2 = await collect.listPayments({ limit: 2, cursor: p1.nextCursor });
    expect(p2.items.map((p) => p.id)).toEqual(ids.slice(2, 4));
    const p3 = await collect.listPayments({ limit: 2, cursor: p2.nextCursor });
    expect(p3.items.map((p) => p.id)).toEqual(ids.slice(4));
    expect(p3.nextCursor).toBeNull();
    expect((await collect.listPayments()).items).toHaveLength(5);
  });

  it('filters by status and q, and validates parameters', async () => {
    const { collect } = makeCollect();
    const a = await collect.createPayment({ amountPaise: 10_000, customerName: 'Meera Nair' }, 'm');
    const b = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    await collect.cancel(b.id, 'm');
    expect((await collect.listPayments({ status: 'cancelled' })).items.map((p) => p.id)).toEqual([
      b.id,
    ]);
    expect((await collect.listPayments({ q: 'meera' })).items.map((p) => p.id)).toEqual([a.id]);
    expect(await code(collect.listPayments({ status: 'weird' as never }))).toBe('VALIDATION_ERROR');
    expect(await code(collect.listPayments({ limit: 0 }))).toBe('VALIDATION_ERROR');
    expect(await code(collect.listPayments({ limit: 101 }))).toBe('VALIDATION_ERROR');
    expect(await code(collect.listPayments({ cursor: 'garbage' }))).toBe('VALIDATION_ERROR');
  });
});

describe('reconcile', () => {
  async function setup() {
    const ctx = makeCollect();
    const { collect } = ctx;
    const mk = async (amountPaise: number) => {
      const p = await collect.createPayment({ amountPaise }, 'm');
      const utr = nextUtr();
      await collect.submitUtr(p.slug, { utr });
      return { p, utr };
    };
    const ok = await mk(49_900);
    const wrong = await mk(10_000);
    const missing = await mk(20_000);
    const csv = [
      'Date,Narration,Debit,Credit',
      `01/03/2026,UPI/${ok.utr}/Asha,,499.00`,
      `01/03/2026,UPI/${wrong.utr}/Ravi,,99.00`,
      '01/03/2026,UPI/999900001111/Unknown,,50.00',
    ].join('\n');
    return { ...ctx, ok, wrong, missing, csv };
  }

  it('previews without changing anything', async () => {
    const { collect, ok, csv } = await setup();
    const report = await collect.reconcile(csv, { actor: 'm' });
    expect(report.summary).toMatchObject({
      matched: 1,
      amountMismatch: 1,
      notFound: 1,
      unmatchedCredits: 1,
    });
    expect(report.applied).toEqual([]);
    expect(report.columns.credit).toBe('Credit');
    expect((await collect.getPayment(ok.p.id)).status).toBe('submitted');
  });

  it('applies only matched payments, with a single reconciled event', async () => {
    const { collect, ok, wrong, csv } = await setup();
    const report = await collect.reconcile(csv, { apply: true, actor: 'owner' });
    expect(report.applied).toEqual([ok.p.id]);
    const approved = await collect.getPayment(ok.p.id);
    expect(approved).toMatchObject({ status: 'approved', decidedBy: 'owner' });
    expect(approved.events.map((e) => e.type)).toEqual(['created', 'utr_submitted', 'reconciled']);
    expect((await collect.getPayment(wrong.p.id)).status).toBe('submitted');
    // Re-running is harmless: nothing submitted-and-matching is left.
    const again = await collect.reconcile(csv, { apply: true, actor: 'owner' });
    expect(again.applied).toEqual([]);
    // ...and the credit already accounted for is not reported as money with no request.
    expect(again.alreadyApproved.map((a) => a.paymentId)).toEqual([ok.p.id]);
    expect(again.summary).toMatchObject({ matched: 0, alreadyApproved: 1, unmatchedCredits: 1 });
    expect((await collect.getPayment(ok.p.id)).events).toHaveLength(3);
  });

  it('rejects empty, oversized and headerless files', async () => {
    const { collect } = makeCollect();
    expect(await code(collect.reconcile('', { actor: 'm' }))).toBe('VALIDATION_ERROR');
    const huge = 'x'.repeat(2 * 1024 * 1024 + 1);
    expect(await code(collect.reconcile(huge, { actor: 'm' }))).toBe('VALIDATION_ERROR');
    expect(await code(collect.reconcile('a,b\n1,2', { actor: 'm' }))).toBe('VALIDATION_ERROR');
  });
});

describe('stats', () => {
  it('counts statuses and sums money', async () => {
    const { collect } = makeCollect();
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const b = await collect.createPayment({ amountPaise: 25_000 }, 'm');
    await collect.createPayment({ amountPaise: 1_000 }, 'm');
    await collect.submitUtr(a.slug, { utr: nextUtr() });
    await collect.submitUtr(b.slug, { utr: nextUtr() });
    await collect.approve(a.id, 'm');
    const s = await collect.stats();
    expect(s.counts).toMatchObject({ created: 1, submitted: 1, approved: 1 });
    expect(s.approvedPaise).toBe(10_000);
    expect(s.pendingVerificationPaise).toBe(25_000);
    expect(s.last7Days.at(-1)).toEqual({ date: '2026-03-01', paise: 10_000 });
  });
});

describe('construction', () => {
  it('rejects a bad reference prefix immediately', () => {
    const options = { store: new MemoryStore(), payee: PAYEE, referencePrefix: 'bad-prefix' };
    expect(() => new UpiCollect(options)).toThrow();
  });
});

describe('dynamic default expiry', () => {
  it('reads a function option on every create', async () => {
    let minutes: number | null = 30;
    const collect = new UpiCollect({
      store: new MemoryStore(),
      payee: PAYEE,
      defaultExpiryMinutes: () => minutes,
      now: () => new Date('2026-03-01T10:00:00.000Z'),
    });
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect(a.expiresAt).toBe('2026-03-01T10:30:00.000Z');
    minutes = null;
    expect((await collect.createPayment({ amountPaise: 10_000 }, 'm')).expiresAt).toBeNull();
  });
});
