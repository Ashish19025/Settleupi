import type { Payment, PaymentEvent } from '@settleupi/core';
import { SettleUpiError } from '@settleupi/core';
import { beforeEach, describe, expect, it } from 'vitest';
import type { UpiStore } from '../src/store';

let seq = 0;

export function samplePayment(over: Partial<Payment> = {}): Payment {
  seq += 1;
  const n = String(seq).padStart(6, '0');
  return {
    id: `id-${n}`,
    slug: `slug${n}abcdefgh`,
    reference: `STL${n}`,
    amountPaise: 49_900,
    currency: 'INR',
    payeeVpa: 'asha.stores@okaxis',
    payeeName: 'Asha Stores',
    note: null,
    customerName: null,
    customerContact: null,
    status: 'created',
    utr: null,
    payerName: null,
    rejectReason: null,
    submittedAt: null,
    decidedAt: null,
    decidedBy: null,
    expiresAt: null,
    createdAt: new Date(Date.UTC(2026, 2, 1, 10, 0, seq)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 2, 1, 10, 0, seq)).toISOString(),
    metadata: {},
    ...over,
  };
}

export function sampleEvent(paymentId: string, over: Partial<PaymentEvent> = {}): PaymentEvent {
  seq += 1;
  return {
    id: `ev-${seq}`,
    paymentId,
    type: 'created',
    actor: 'system',
    data: {},
    createdAt: new Date().toISOString(),
    ...over,
  };
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SettleUpiError);
  expect((err as SettleUpiError).code).toBe(code);
}

/** Runs the same behavioural suite against every UpiStore implementation. */
export function storeContract(name: string, makeStore: () => Promise<UpiStore> | UpiStore) {
  describe(`${name} store contract`, () => {
    let store: UpiStore;
    beforeEach(async () => {
      store = await makeStore();
    });

    const add = async (over: Partial<Payment> = {}) => {
      const p = samplePayment(over);
      await store.insert(p, sampleEvent(p.id));
      return p;
    };

    it('round-trips a payment by id and slug, including metadata and timestamps', async () => {
      const p = await add({
        note: 'Order #12',
        metadata: { orderId: 12, tags: ['a'] },
        expiresAt: '2026-03-03T10:00:00.000Z',
      });
      expect(await store.getById(p.id)).toEqual(p);
      expect(await store.getBySlug(p.slug)).toEqual(p);
      expect(await store.getById('nope')).toBeNull();
      expect(await store.getBySlug('nope')).toBeNull();
    });

    it('stores the creation event and returns events oldest first', async () => {
      const p = await add();
      const later = sampleEvent(p.id, { type: 'cancelled' });
      await store.update(
        p.id,
        'created',
        { status: 'cancelled', updatedAt: later.createdAt },
        later,
      );
      const events = await store.listEvents(p.id);
      expect(events.map((e) => e.type)).toEqual(['created', 'cancelled']);
    });

    it('rejects duplicate slug and reference with CONFLICT', async () => {
      const p = await add();
      await expectCode(store.insert(samplePayment({ slug: p.slug }), sampleEvent('x')), 'CONFLICT');
      await expectCode(
        store.insert(samplePayment({ reference: p.reference }), sampleEvent('x')),
        'CONFLICT',
      );
    });

    it('does not leave a payment behind when inserting fails', async () => {
      const p = await add();
      const dup = samplePayment({ slug: p.slug });
      await expectCode(store.insert(dup, sampleEvent(dup.id)), 'CONFLICT');
      expect(await store.getById(dup.id)).toBeNull();
    });

    it('update applies the patch and appends the event', async () => {
      const p = await add();
      const ev = sampleEvent(p.id, { type: 'utr_submitted', actor: 'payer' });
      const updated = await store.update(
        p.id,
        'created',
        {
          status: 'submitted',
          utr: '412345678901',
          payerName: 'Ravi',
          submittedAt: ev.createdAt,
          updatedAt: ev.createdAt,
        },
        ev,
      );
      expect(updated).toMatchObject({
        status: 'submitted',
        utr: '412345678901',
        payerName: 'Ravi',
      });
      expect(await store.getById(p.id)).toEqual(updated);
    });

    it('update throws CONFLICT when the status moved on, and NOT_FOUND for unknown ids', async () => {
      const p = await add();
      const ev = () => sampleEvent(p.id);
      await store.update(
        p.id,
        'created',
        { status: 'cancelled', updatedAt: new Date().toISOString() },
        ev(),
      );
      await expectCode(
        store.update(
          p.id,
          'created',
          { status: 'approved', updatedAt: new Date().toISOString() },
          ev(),
        ),
        'CONFLICT',
      );
      await expectCode(
        store.update(
          'missing',
          'created',
          { status: 'approved', updatedAt: new Date().toISOString() },
          ev(),
        ),
        'NOT_FOUND',
      );
      // The failed update must not have written an event.
      expect((await store.listEvents(p.id)).map((e) => e.type)).toEqual(['created', 'created']);
    });

    it('enforces UTR uniqueness across submitted and approved payments only', async () => {
      const a = await add();
      const b = await add();
      const now = () => new Date().toISOString();
      const submit = (id: string) =>
        store.update(
          id,
          'created',
          { status: 'submitted', utr: '412345678901', updatedAt: now() },
          sampleEvent(id),
        );

      await submit(a.id);
      await expectCode(submit(b.id), 'UTR_ALREADY_USED');
      expect((await store.getById(b.id))?.status).toBe('created');

      // Still unique once approved...
      await store.update(
        a.id,
        'submitted',
        { status: 'approved', updatedAt: now() },
        sampleEvent(a.id),
      );
      await expectCode(submit(b.id), 'UTR_ALREADY_USED');
    });

    it('releases a UTR when its payment is rejected', async () => {
      const a = await add();
      const b = await add();
      const now = () => new Date().toISOString();
      await store.update(
        a.id,
        'created',
        { status: 'submitted', utr: '412345678901', updatedAt: now() },
        sampleEvent(a.id),
      );
      await store.update(
        a.id,
        'submitted',
        { status: 'rejected', updatedAt: now() },
        sampleEvent(a.id),
      );
      await store.update(
        b.id,
        'created',
        { status: 'submitted', utr: '412345678901', updatedAt: now() },
        sampleEvent(b.id),
      );
      expect((await store.getById(b.id))?.status).toBe('submitted');
    });

    it('lists newest first with status and text filters', async () => {
      const a = await add({ customerName: 'Ravi Kumar' });
      const b = await add({ note: 'Invoice 100%_done' });
      const c = await add({ status: 'submitted', utr: '412345678902' });
      expect((await store.list({ limit: 10 })).map((p) => p.id)).toEqual([c.id, b.id, a.id]);
      expect((await store.list({ limit: 10, status: 'submitted' })).map((p) => p.id)).toEqual([
        c.id,
      ]);
      expect((await store.list({ limit: 10, q: 'ravi' })).map((p) => p.id)).toEqual([a.id]);
      expect((await store.list({ limit: 10, q: '412345678902' })).map((p) => p.id)).toEqual([c.id]);
      expect(
        (await store.list({ limit: 10, q: a.reference.toLowerCase() })).map((p) => p.id),
      ).toEqual([a.id]);
      // LIKE wildcards in the search are literal characters.
      expect((await store.list({ limit: 10, q: '100%_' })).map((p) => p.id)).toEqual([b.id]);
      expect(await store.list({ limit: 10, q: '%' })).toHaveLength(1);
      expect(await store.list({ limit: 10, q: "x' OR '1'='1" })).toHaveLength(0);
    });

    it('pages with a (createdAt, id) position, breaking createdAt ties by id', async () => {
      const same = '2026-03-01T12:00:00.000Z';
      const p1 = await add({ createdAt: same });
      const p2 = await add({ createdAt: same });
      const p3 = await add({ createdAt: same });
      const newest = await add({ createdAt: '2026-03-02T00:00:00.000Z' });
      const order = [newest, p3, p2, p1].map((p) => p.id);
      const page1 = await store.list({ limit: 2 });
      expect(page1.map((p) => p.id)).toEqual(order.slice(0, 2));
      const last = page1[1]!;
      const page2 = await store.list({
        limit: 2,
        after: { createdAt: last.createdAt, id: last.id },
      });
      expect(page2.map((p) => p.id)).toEqual(order.slice(2));
    });

    it('finds live (submitted or approved) payments by UTR', async () => {
      const a = await add({ status: 'submitted', utr: '412345678901' });
      const b = await add({ status: 'approved', utr: '412345678903' });
      await add({ status: 'rejected', utr: '412345678904' });
      await add({ status: 'created' });
      const found = await store.findLiveByUtrs([
        '412345678901',
        '412345678903',
        '412345678904',
        '999999999990',
      ]);
      expect(found.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
      expect(await store.findLiveByUtrs([])).toEqual([]);
    });

    it('finds only overdue created payments', async () => {
      const due = await add({ expiresAt: '2026-03-01T10:00:00.000Z' });
      await add({ expiresAt: '2026-03-01T11:00:00.000Z' });
      await add({ expiresAt: null });
      await add({
        status: 'submitted',
        utr: '412345678904',
        expiresAt: '2026-03-01T09:00:00.000Z',
      });
      const found = await store.findExpirable('2026-03-01T10:30:00.000Z', 10);
      expect(found.map((p) => p.id)).toEqual([due.id]);
      expect(await store.findExpirable('2026-03-01T10:30:00.000Z', 0)).toEqual([]);
    });

    it('computes stats: counts, totals and seven approved-per-day buckets', async () => {
      const now = new Date('2026-03-07T15:00:00.000Z');
      await add({ status: 'created' });
      await add({ status: 'submitted', utr: '412345678905', amountPaise: 20_000 });
      await add({
        status: 'approved',
        utr: '412345678906',
        amountPaise: 10_000,
        decidedAt: '2026-03-07T01:00:00.000Z',
      });
      await add({
        status: 'approved',
        utr: '412345678907',
        amountPaise: 5_000,
        decidedAt: '2026-03-07T02:00:00.000Z',
      });
      await add({
        status: 'approved',
        utr: '412345678908',
        amountPaise: 7_000,
        decidedAt: '2026-03-01T23:59:00.000Z',
      });
      await add({
        status: 'approved',
        utr: '412345678909',
        amountPaise: 9_000,
        decidedAt: '2026-02-28T23:59:00.000Z',
      });
      const stats = await store.stats(now);
      expect(stats.counts).toEqual({
        created: 1,
        submitted: 1,
        approved: 4,
        rejected: 0,
        cancelled: 0,
        expired: 0,
      });
      expect(stats.approvedPaise).toBe(31_000);
      expect(stats.pendingVerificationPaise).toBe(20_000);
      expect(stats.last7Days.map((d) => d.date)).toEqual([
        '2026-03-01',
        '2026-03-02',
        '2026-03-03',
        '2026-03-04',
        '2026-03-05',
        '2026-03-06',
        '2026-03-07',
      ]);
      expect(stats.last7Days.map((d) => d.paise)).toEqual([7_000, 0, 0, 0, 0, 0, 15_000]);
    });

    it('on an empty store, returns zeros', async () => {
      const stats = await store.stats(new Date('2026-03-07T15:00:00.000Z'));
      expect(stats.approvedPaise).toBe(0);
      expect(stats.last7Days).toHaveLength(7);
    });
  });
}
