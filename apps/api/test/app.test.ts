import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { CreateAppOptions } from '../src/app';
import { TOKEN_TTL_MS, issueToken, verifyToken } from '../src/auth';
import type { Config } from '../src/config';

const config: Config = {
  databaseUrl: null,
  adminPassword: 'correct-horse',
  sessionSecret: 'x'.repeat(40),
  payeeVpa: 'asha.stores@okaxis',
  payeeName: 'Asha Stores',
  corsOrigins: [],
  port: 4000,
  trustProxy: false,
};

function build(extra: Partial<CreateAppOptions> = {}) {
  return createApp({ config, ...extra });
}

async function login(app: ReturnType<typeof build>['app']): Promise<string> {
  const res = await request(app).post('/auth/login').send({ password: config.adminPassword });
  return res.body.token as string;
}

describe('auth', () => {
  it('rejects a wrong or missing password with 401', async () => {
    const { app } = build();
    for (const body of [{ password: 'nope' }, {}, { password: 123 }, undefined]) {
      const res = await request(app).post('/auth/login').send(body);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('issues a token that works on merchant routes and /auth/me', async () => {
    const { app } = build();
    const res = await request(app).post('/auth/login').send({ password: config.adminPassword });
    expect(res.status).toBe(200);
    expect(res.body.token).toMatch(/^[\w-]+\.[\w-]+$/);
    const ttl = Date.parse(res.body.expiresAt) - Date.now();
    expect(ttl).toBeGreaterThan(TOKEN_TTL_MS - 60_000);
    expect(ttl).toBeLessThanOrEqual(TOKEN_TTL_MS);

    const headers = { Authorization: `Bearer ${res.body.token}` };
    const me = await request(app).get('/auth/me').set(headers);
    expect(me.body).toMatchObject({ actor: 'admin', expiresAt: res.body.expiresAt });
    expect((await request(app).get('/stats').set(headers)).status).toBe(200);
  });

  it('rejects tampered, foreign-signed, malformed and expired tokens', async () => {
    const { app } = build();
    const token = await login(app);
    const [body, sig] = token.split('.') as [string, string];
    const forgedBody = Buffer.from(
      JSON.stringify({ sub: 'admin', iat: 0, exp: Date.now() + 1e9 }),
    ).toString('base64url');
    const expired = issueToken(
      config.sessionSecret,
      new Date(Date.now() - TOKEN_TTL_MS - 1000),
    ).token;
    const otherSecret = issueToken('y'.repeat(40)).token;
    const bad = [
      `${forgedBody}.${sig}`, // payload swapped, signature kept
      `${body}.${sig.slice(0, -2)}AA`, // signature altered
      `${body}.`,
      body,
      'garbage',
      expired,
      otherSecret,
    ];
    for (const t of bad) {
      const res = await request(app).get('/auth/me').set('Authorization', `Bearer ${t}`);
      expect(res.status, t).toBe(401);
    }
    expect((await request(app).get('/auth/me').set('Authorization', token)).status).toBe(401);
    expect((await request(app).get('/auth/me')).status).toBe(401);
  });

  it('verifyToken honours the clock', () => {
    const issued = issueToken(config.sessionSecret, new Date('2026-01-01T00:00:00Z'));
    expect(
      verifyToken(issued.token, config.sessionSecret, new Date('2026-01-01T11:59:00Z')),
    ).not.toBeNull();
    expect(
      verifyToken(issued.token, config.sessionSecret, new Date('2026-01-01T12:00:00Z')),
    ).toBeNull();
  });
});

describe('route protection', () => {
  it.each([
    ['get', '/payments'],
    ['post', '/payments'],
    ['get', '/payments/x'],
    ['post', '/payments/x/approve'],
    ['post', '/reconcile'],
    ['get', '/stats'],
    ['get', '/settings'],
    ['put', '/settings'],
    ['get', '/auth/me'],
  ] as const)('%s %s needs a token', async (method, path) => {
    const { app } = build();
    expect((await request(app)[method](path)).status).toBe(401);
  });

  it('keeps payer routes public and unknown paths 404 as JSON', async () => {
    const { app } = build();
    const token = await login(app);
    const created = await request(app)
      .post('/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({ amountPaise: 25_000 });
    expect(created.status).toBe(201);
    expect(created.body.payeeVpa).toBe('asha.stores@okaxis');
    const pub = await request(app).get(`/public/payments/${created.body.slug}`);
    expect(pub.status).toBe(200);
    const missing = await request(app).get('/nope');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('health and hardening', () => {
  it('GET /health answers without auth', async () => {
    const { app } = build();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, db: 'memory' });
  });

  it('reports 503 when the database ping fails', async () => {
    const pool = {
      query: async () => {
        throw new Error('connection refused');
      },
    };
    const { app } = build({ pool: pool as never });
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ ok: false, db: 'down' });
  });

  it('sets security headers and hides x-powered-by', async () => {
    const { app } = build();
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('only allows configured CORS origins', async () => {
    const { app } = createApp({ config: { ...config, corsOrigins: ['https://dash.example.com'] } });
    const ok = await request(app).get('/health').set('Origin', 'https://dash.example.com');
    expect(ok.headers['access-control-allow-origin']).toBe('https://dash.example.com');
    const other = await request(app).get('/health').set('Origin', 'https://evil.example.com');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('settings', () => {
  const valid = {
    payeeVpa: 'New.Shop@okicici',
    payeeName: 'New Shop',
    merchantCode: null,
    defaultExpiryMinutes: 60,
  };

  it('returns env defaults, then saved values, which new payments use', async () => {
    const { app } = build();
    const headers = { Authorization: `Bearer ${await login(app)}` };
    const initial = await request(app).get('/settings').set(headers);
    expect(initial.body).toEqual({
      payeeVpa: 'asha.stores@okaxis',
      payeeName: 'Asha Stores',
      merchantCode: null,
      defaultExpiryMinutes: 2880,
    });

    const saved = await request(app).put('/settings').set(headers).send(valid);
    expect(saved.status).toBe(200);
    expect(saved.body.payeeVpa).toBe('new.shop@okicici'); // normalised
    expect((await request(app).get('/settings').set(headers)).body).toEqual(saved.body);

    const payment = (
      await request(app).post('/payments').set(headers).send({ amountPaise: 10_000 })
    ).body;
    expect(payment.payeeVpa).toBe('new.shop@okicici');
    expect(Date.parse(payment.expiresAt) - Date.parse(payment.createdAt)).toBe(60 * 60_000);
  });

  it('0 minutes means links never expire', async () => {
    const { app } = build();
    const headers = { Authorization: `Bearer ${await login(app)}` };
    await request(app)
      .put('/settings')
      .set(headers)
      .send({ ...valid, defaultExpiryMinutes: 0 });
    const p = await request(app).post('/payments').set(headers).send({ amountPaise: 10_000 });
    expect(p.body.expiresAt).toBeNull();
  });

  it.each([
    [{ ...valid, payeeVpa: 'not-a-vpa' }],
    [{ ...valid, payeeVpa: undefined }],
    [{ ...valid, payeeName: '' }],
    [{ ...valid, payeeName: 'x'.repeat(51) }],
    [{ ...valid, payeeName: '!!!' }],
    [{ ...valid, merchantCode: '12' }],
    [{ ...valid, defaultExpiryMinutes: -5 }],
    [{ ...valid, defaultExpiryMinutes: 1.5 }],
    [{ ...valid, defaultExpiryMinutes: '60' }],
    [{ ...valid, defaultExpiryMinutes: 999_999_999 }],
  ])('rejects invalid settings %j', async (body) => {
    const { app } = build();
    const headers = { Authorization: `Bearer ${await login(app)}` };
    const res = await request(app).put('/settings').set(headers).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    // Nothing was saved.
    expect((await request(app).get('/settings').set(headers)).body.payeeName).toBe('Asha Stores');
  });

  it('accepts a 4-digit merchant code', async () => {
    const { app } = build();
    const headers = { Authorization: `Bearer ${await login(app)}` };
    const res = await request(app)
      .put('/settings')
      .set(headers)
      .send({ ...valid, merchantCode: '5411' });
    expect(res.body.merchantCode).toBe('5411');
  });
});

describe('rate limiting', () => {
  const tiny = { limit: 2, windowMs: 60_000 };

  it('limits failed logins per IP, but not successful ones', async () => {
    const { app } = build({ rateLimits: { login: tiny } });
    for (let i = 0; i < 3; i += 1) {
      await request(app).post('/auth/login').send({ password: config.adminPassword });
    }
    expect((await request(app).post('/auth/login').send({ password: 'bad' })).status).toBe(401);
    expect((await request(app).post('/auth/login').send({ password: 'bad' })).status).toBe(401);
    const blocked = await request(app).post('/auth/login').send({ password: 'bad' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('limits UTR submissions', async () => {
    const { app, collect } = build({ rateLimits: { utr: tiny } });
    const p = await collect.createPayment({ amountPaise: 10_000 }, 'admin');
    const post = () =>
      request(app).post(`/public/payments/${p.slug}/utr`).send({ utr: '412345678901' });
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(409); // already submitted, still counts
    const blocked = await post();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});
