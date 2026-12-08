import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createUpiRouter, upiErrorHandler } from '../src';
import { makeCollect, nextUtr } from './helpers';

function build() {
  const ctx = makeCollect();
  const app = express();
  app.use(
    '/upi',
    createUpiRouter(ctx.collect, {
      authenticate: (req, res, next) => {
        if (req.get('authorization') !== 'Bearer ok') {
          res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'nope' } });
          return;
        }
        (req as { settleupiActor?: string }).settleupiActor = 'owner';
        next();
      },
    }),
  );
  app.use(upiErrorHandler);
  return { app, ...ctx };
}

const auth = { Authorization: 'Bearer ok' };

describe('auth boundary', () => {
  it.each([
    ['get', '/upi/payments'],
    ['post', '/upi/payments'],
    ['get', '/upi/payments/abc'],
    ['post', '/upi/payments/abc/approve'],
    ['post', '/upi/payments/abc/reject'],
    ['post', '/upi/payments/abc/cancel'],
    ['post', '/upi/reconcile'],
    ['get', '/upi/stats'],
  ] as const)('%s %s requires authentication', async (method, path) => {
    const { app } = build();
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
  });

  it('public routes work without it', async () => {
    const { app, collect } = build();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    expect((await request(app).get(`/upi/public/payments/${p.slug}`)).status).toBe(200);
  });

  it('fails closed when authenticate passes but sets no actor', async () => {
    const { collect } = makeCollect();
    const app = express();
    app.use(createUpiRouter(collect, { authenticate: (_req, _res, next) => next() }));
    expect((await request(app).get('/stats')).status).toBe(401);
    expect((await request(app).get('/payments')).status).toBe(401);
  });

  it('supports a custom getActor', async () => {
    const { collect } = makeCollect();
    const app = express();
    app.use(
      createUpiRouter(collect, {
        authenticate: (_req, _res, next) => next(),
        getActor: () => 'custom',
      }),
    );
    const res = await request(app).post('/payments').send({ amountPaise: 10_000 });
    expect(res.status).toBe(201);
    const events = (await request(app).get(`/payments/${res.body.id}`)).body.events;
    expect(events[0].actor).toBe('custom');
  });
});

describe('merchant routes', () => {
  it('runs the full lifecycle over HTTP', async () => {
    const { app } = build();
    const created = await request(app)
      .post('/upi/payments')
      .set(auth)
      .send({ amountPaise: 49_900, note: 'Order 1' });
    expect(created.status).toBe(201);
    const { id, slug } = created.body;

    const pub = await request(app)
      .post(`/upi/public/payments/${slug}/utr`)
      .send({ utr: nextUtr(), payerName: 'Ravi' });
    expect(pub.status).toBe(200);
    expect(pub.body.status).toBe('submitted');

    const list = await request(app).get('/upi/payments?status=submitted&limit=5').set(auth);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.nextCursor).toBeNull();

    expect((await request(app).get(`/upi/payments/${id}`).set(auth)).body.events).toHaveLength(2);
    const approved = await request(app).post(`/upi/payments/${id}/approve`).set(auth);
    expect(approved.body.status).toBe('approved');
    expect((await request(app).get('/upi/stats').set(auth)).body.approvedPaise).toBe(49_900);
  });

  it('reject and cancel', async () => {
    const { app } = build();
    const a = (await request(app).post('/upi/payments').set(auth).send({ amountPaise: 10_000 }))
      .body;
    const cancelled = await request(app).post(`/upi/payments/${a.id}/cancel`).set(auth);
    expect(cancelled.body.status).toBe('cancelled');
    const b = (await request(app).post('/upi/payments').set(auth).send({ amountPaise: 10_000 }))
      .body;
    await request(app).post(`/upi/public/payments/${b.slug}/utr`).send({ utr: nextUtr() });
    const noReason = await request(app).post(`/upi/payments/${b.id}/reject`).set(auth).send({});
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('VALIDATION_ERROR');
    const ok = await request(app)
      .post(`/upi/payments/${b.id}/reject`)
      .set(auth)
      .send({ reason: 'not received' });
    expect(ok.body).toMatchObject({ status: 'rejected', rejectReason: 'not received' });
  });

  it('reconcile preview and apply, and rejects bad bodies', async () => {
    const { app } = build();
    const p = (await request(app).post('/upi/payments').set(auth).send({ amountPaise: 10_000 }))
      .body;
    const utr = nextUtr();
    await request(app).post(`/upi/public/payments/${p.slug}/utr`).send({ utr });
    const csv = `Narration,Credit\nUPI/${utr}/x,100.00`;
    const preview = await request(app).post('/upi/reconcile').set(auth).send({ csv });
    expect(preview.body.summary.matched).toBe(1);
    expect(preview.body.applied).toEqual([]);
    const applied = await request(app).post('/upi/reconcile').set(auth).send({ csv, apply: true });
    expect(applied.body.applied).toEqual([p.id]);
    const badApply = await request(app)
      .post('/upi/reconcile')
      .set(auth)
      .send({ csv, apply: 'yes' });
    expect(badApply.status).toBe(400);
    const badCsv = await request(app)
      .post('/upi/reconcile')
      .set(auth)
      .send({ csv: 'nothing useful' });
    expect(badCsv.status).toBe(400);
  });

  it('returns the structured error body with the right status', async () => {
    const { app } = build();
    const notFound = await request(app).get('/upi/payments/nope').set(auth);
    expect(notFound.status).toBe(404);
    expect(notFound.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Payment not found.' } });
    const badAmount = await request(app).post('/upi/payments').set(auth).send({ amountPaise: 1 });
    expect(badAmount.status).toBe(400);
    expect(badAmount.body.error.details).toMatchObject({ min: 100 });
    expect((await request(app).get('/upi/payments?status=bogus').set(auth)).status).toBe(400);
    expect((await request(app).get('/upi/payments?limit=abc').set(auth)).status).toBe(400);
    expect((await request(app).get('/upi/payments?status=a&status=b').set(auth)).status).toBe(400);
  });

  it('maps malformed and oversized JSON to VALIDATION_ERROR', async () => {
    const { app } = build();
    const bad = await request(app)
      .post('/upi/payments')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('{oops');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    const big = await request(app)
      .post('/upi/payments')
      .set(auth)
      .send({ amountPaise: 10_000, note: 'x'.repeat(40_000) });
    expect(big.status).toBe(400);
    expect(big.body.error.code).toBe('VALIDATION_ERROR');
    const arr = await request(app).post('/upi/payments').set(auth).send([1]);
    expect(arr.status).toBe(400);
  });

  it('409 for a conflicting transition', async () => {
    const { app } = build();
    const a = (await request(app).post('/upi/payments').set(auth).send({ amountPaise: 10_000 }))
      .body;
    await request(app).post(`/upi/payments/${a.id}/approve`).set(auth);
    const again = await request(app).post(`/upi/payments/${a.id}/approve`).set(auth);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
  });
});

describe('public routes', () => {
  it('hides private fields and 404s on junk slugs', async () => {
    const { app, collect } = build();
    const p = await collect.createPayment(
      { amountPaise: 10_000, customerContact: 'secret@x.in' },
      'm',
    );
    const res = await request(app).get(`/upi/public/payments/${p.slug}`);
    expect(res.body).not.toHaveProperty('id');
    expect(JSON.stringify(res.body)).not.toContain('secret@x.in');
    expect((await request(app).get('/upi/public/payments/junk!')).status).toBe(404);
  });

  it('409 UTR_ALREADY_USED and 410 PAYMENT_EXPIRED', async () => {
    const { app, collect, clock } = build();
    const a = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const b = await collect.createPayment({ amountPaise: 10_000, expiresInMinutes: 1 }, 'm');
    const c = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const utr = nextUtr();
    await request(app).post(`/upi/public/payments/${a.slug}/utr`).send({ utr });
    const dup = await request(app).post(`/upi/public/payments/${c.slug}/utr`).send({ utr });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('UTR_ALREADY_USED');
    clock.advance(5);
    const late = await request(app)
      .post(`/upi/public/payments/${b.slug}/utr`)
      .send({ utr: nextUtr() });
    expect(late.status).toBe(410);
    expect(late.body.error.code).toBe('PAYMENT_EXPIRED');
  });

  it('serves the QR as a non-sniffable SVG', async () => {
    const { app, collect } = build();
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'm');
    const res = await request(app).get(`/upi/public/payments/${p.slug}/qr.svg`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(res.body).toString('utf8').startsWith('<svg')).toBe(true);
  });
});

describe('error handler', () => {
  it('hides internals of unexpected errors', async () => {
    const app = express();
    app.get('/boom', async () => {
      throw new Error('db password is hunter2');
    });
    app.use(upiErrorHandler);
    const original = console.error;
    console.error = () => undefined;
    try {
      const res = await request(app).get('/boom');
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(res.body)).not.toContain('hunter2');
    } finally {
      console.error = original;
    }
  });
});

describe('Express 4 compatibility', () => {
  // Express 4 ignores the promise a handler returns. Call each route's last handler the
  // way Express 4 would and check that a failure still reaches `next(err)`.
  it('passes async failures to next() instead of leaving a rejected promise', async () => {
    const { collect } = makeCollect();
    const router = createUpiRouter(collect, {
      authenticate: (req, _res, next) => {
        (req as { settleupiActor?: string }).settleupiActor = 'owner';
        next();
      },
    });
    type Layer = {
      route?: { path: string; stack: Array<{ handle: (...args: unknown[]) => unknown }> };
    };
    const routes = (router as unknown as { stack: Layer[] }).stack.filter((l) => l.route);
    expect(routes.length).toBe(11);
    for (const layer of routes) {
      const handler = layer.route!.stack.at(-1)!.handle;
      const req = { params: { slug: 'nope', id: 'nope' }, query: {}, body: {} };
      const res = { setHeader: () => undefined, json: () => undefined, send: () => undefined };
      const err = await new Promise<unknown>((resolve, reject) => {
        const returned = handler(req, res, resolve);
        if (returned instanceof Promise) returned.catch(reject);
        setTimeout(() => reject(new Error(`${layer.route!.path} never called next`)), 1000);
      });
      expect(err, layer.route!.path).toBeInstanceOf(Error);
    }
  });
});
