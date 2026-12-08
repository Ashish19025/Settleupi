import { SettleUpiError } from '@settleupi/core';
import {
  MemoryStore,
  PostgresStore,
  UpiCollect,
  createUpiRouter,
  upiErrorHandler,
} from '@settleupi/server';
import type { UpiStore } from '@settleupi/server';
import cors from 'cors';
import express from 'express';
import type { Express, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Pool } from 'pg';
import { issueToken, passwordMatches, requireAdmin } from './auth';
import type { Config } from './config';
import {
  MemorySettingsStore,
  PgSettingsStore,
  createSettingsReader,
  parseSettings,
} from './settings';
import type { SettingsStore } from './settings';

interface Limit {
  limit: number;
  windowMs: number;
}

export interface RateLimits {
  login: Limit;
  utr: Limit;
  publicReads: Limit;
}

const MINUTES = 60_000;
export const DEFAULT_RATE_LIMITS: RateLimits = {
  // Counts failed attempts only, so owning the password never locks you out.
  login: { limit: 10, windowMs: 15 * MINUTES },
  utr: { limit: 20, windowMs: 15 * MINUTES },
  // A checkout page polls every 5 s (180 reads per 15 min), and many mobile payers share
  // one carrier IP (CGNAT), so this has to leave room for several open checkouts at once.
  publicReads: { limit: 1500, windowMs: 15 * MINUTES },
};

export interface CreateAppOptions {
  config: Config;
  /** Use a database. Gives a PostgresStore, a settings table and a real health check. */
  pool?: Pool;
  /** Without a pool: any store (default in-memory, for tests and quick demos). */
  store?: UpiStore;
  settingsStore?: SettingsStore;
  rateLimits?: Partial<RateLimits>;
  now?: () => Date;
}

export interface AppContext {
  app: Express;
  collect: UpiCollect;
}

function limiter(rule: Limit, message: string, skipSuccessfulRequests = false): RequestHandler {
  return rateLimit({
    windowMs: rule.windowMs,
    limit: rule.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    // Hand over to the shared error handler so the body matches every other error.
    handler: (_req, _res, next) => next(new SettleUpiError('RATE_LIMITED', message)),
  });
}

/** Builds the Express app without listening, so tests and `main` share one code path. */
export function createApp(options: CreateAppOptions): AppContext {
  const { config } = options;
  const limits = { ...DEFAULT_RATE_LIMITS, ...options.rateLimits };
  const store = options.pool
    ? new PostgresStore(options.pool)
    : (options.store ?? new MemoryStore());
  const settingsStore =
    options.settingsStore ??
    (options.pool ? new PgSettingsStore(options.pool) : new MemorySettingsStore());
  const settings = createSettingsReader(settingsStore, config);

  const collect = new UpiCollect({
    store,
    payee: settings.payee,
    defaultExpiryMinutes: settings.defaultExpiry,
    now: options.now,
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  // The QR image is public and meant to be embedded by a dashboard on another origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  if (config.corsOrigins.length > 0) {
    app.use(
      cors({ origin: config.corsOrigins, allowedHeaders: ['Authorization', 'Content-Type'] }),
    );
  }

  const admin = requireAdmin(config.sessionSecret);
  const small = express.json({ limit: '32kb' });

  app.get('/health', async (_req, res) => {
    try {
      if (options.pool) await options.pool.query('SELECT 1');
      res.json({ ok: true, db: options.pool ? 'up' : 'memory' });
    } catch {
      res.status(503).json({ ok: false, db: 'down' });
    }
  });

  // ---- auth
  app.post(
    '/auth/login',
    limiter(limits.login, 'Too many failed sign-ins. Try again later.', true),
    small,
    (req, res) => {
      const body: unknown = req.body;
      const password =
        typeof body === 'object' && body !== null
          ? (body as { password?: unknown }).password
          : undefined;
      if (!passwordMatches(password, config.adminPassword)) {
        throw new SettleUpiError('UNAUTHORIZED', 'Incorrect password.');
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(issueToken(config.sessionSecret, options.now?.()));
    },
  );

  app.get('/auth/me', admin, (req, res) => {
    const exp = (req as { settleupiTokenExp?: number }).settleupiTokenExp;
    res.json({
      actor: (req as { settleupiActor?: string }).settleupiActor,
      expiresAt: new Date(exp ?? 0).toISOString(),
    });
  });

  // ---- settings
  app.get('/settings', admin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await settings.current());
  });

  app.put('/settings', admin, small, async (req, res) => {
    const next = parseSettings(req.body);
    await settingsStore.set(next);
    res.setHeader('Cache-Control', 'no-store');
    res.json(next);
  });

  // ---- payer routes: rate limits first, then the library router
  app.use('/public', limiter(limits.publicReads, 'Too many requests. Slow down.'));
  app.post(
    '/public/payments/:slug/utr',
    limiter(limits.utr, 'Too many UTR submissions. Try again later.'),
  );
  app.use(createUpiRouter(collect, { authenticate: admin }));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });
  app.use(upiErrorHandler);

  return { app, collect };
}
