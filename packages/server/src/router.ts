import { SettleUpiError, isPaymentStatus, qrSvg } from '@settleupi/core';
import type { CreatePaymentInput, PaymentStatus } from '@settleupi/core';
import { Router, json } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import type { UpiCollect } from './collect';
import { upiErrorHandler } from './error-handler';
import { invalid, isPlainObject } from './validation';

/** A request your `authenticate` middleware has marked with the merchant's identity. */
export type ActorRequest = Request & { settleupiActor?: string };

export interface UpiRouterOptions {
  /**
   * Middleware that rejects unauthenticated requests (respond 401 or call `next(err)`),
   * and otherwise sets `req.settleupiActor` (or lets `getActor` find the user). Applied to
   * merchant routes only; the `/public/*` payer routes never see it.
   */
  authenticate: RequestHandler;
  /** Who is acting, for the audit trail. Default: `req.settleupiActor`. */
  getActor?: (req: Request) => string | undefined;
  /** Body size limit for all JSON routes except `/reconcile`. Default `32kb`. */
  jsonLimit?: string | number;
  /**
   * Body size limit for `POST /reconcile` (bank statements). Default `3mb`: the CSV itself is
   * capped at 2 MB, and JSON escaping (quotes, newlines) needs room on top of that.
   */
  reconcileLimit?: string | number;
}

/** Mutating a payment mutates money records; never let a CDN or browser keep a response. */
function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
}

function bodyObject(req: Request): Record<string, unknown> {
  const body: unknown = req.body ?? {};
  if (!isPlainObject(body)) throw invalid('Request body must be a JSON object.');
  return body;
}

function queryText(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw invalid(`${name} must be a single value.`, { field: name });
  return value;
}

/** Express params are `string`, but typed `string | string[]` in some versions. */
const param = (req: Request, name: string): string => String(req.params[name] ?? '');

/**
 * Express 5 forwards a rejected promise to the error handler by itself, but Express 4
 * (also supported, see peerDependencies) does not: an async handler that throws would
 * leave the request hanging and raise an unhandledRejection. Wrapping every handler
 * makes both versions behave the same.
 */
const wrap =
  (fn: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

/**
 * Builds the HTTP API the `@settleupi/core` client talks to. Mount it anywhere:
 * `app.use('/upi', createUpiRouter(collect, { authenticate }))`.
 */
export function createUpiRouter(collect: UpiCollect, options: UpiRouterOptions): Router {
  const { authenticate } = options;
  const getActor = options.getActor ?? ((req: Request) => (req as ActorRequest).settleupiActor);
  const small = json({ limit: options.jsonLimit ?? '32kb' });
  const large = json({ limit: options.reconcileLimit ?? '3mb' });

  // Authentication runs before the body is parsed, so strangers cannot make us buffer 3 MB.
  const guard = (parser: RequestHandler): RequestHandler[] => [authenticate, parser];

  const actorOf = (req: Request): string => {
    const actor = getActor(req);
    if (!actor) {
      // `authenticate` passed but identified nobody: a wiring mistake, so fail closed.
      throw new SettleUpiError('UNAUTHORIZED', 'Authentication required.');
    }
    return actor;
  };

  const router = Router();

  // ------------------------------------------------------------------ payer (public)

  router.get(
    '/public/payments/:slug',
    wrap(async (req, res) => {
      noStore(res);
      res.json(await collect.getPublicPayment(param(req, 'slug')));
    }),
  );

  router.post(
    '/public/payments/:slug/utr',
    small,
    wrap(async (req, res) => {
      noStore(res);
      const body = bodyObject(req);
      res.json(
        await collect.submitUtr(param(req, 'slug'), {
          utr: body.utr as string,
          payerName: body.payerName as string | undefined,
        }),
      );
    }),
  );

  router.get(
    '/public/payments/:slug/qr.svg',
    wrap(async (req, res) => {
      const payment = await collect.getPublicPayment(param(req, 'slug'));
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // An SVG opened directly must never be able to run script.
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      res.send(qrSvg(payment.upiUri, { title: `Pay ${payment.payeeName} with UPI` }));
    }),
  );

  // ------------------------------------------------------------------ merchant (authenticated)

  router.get(
    '/payments',
    authenticate,
    wrap(async (req, res) => {
      noStore(res);
      actorOf(req);
      const status = queryText(req, 'status');
      if (status !== undefined && !isPaymentStatus(status)) {
        throw invalid('status is not a valid payment status.', { field: 'status' });
      }
      const rawLimit = queryText(req, 'limit');
      const limit = rawLimit === undefined ? undefined : Number(rawLimit);
      if (limit !== undefined && !Number.isInteger(limit)) {
        throw invalid('limit must be a whole number.', { field: 'limit' });
      }
      res.json(
        await collect.listPayments({
          status: status as PaymentStatus | undefined,
          q: queryText(req, 'q'),
          limit,
          cursor: queryText(req, 'cursor'),
        }),
      );
    }),
  );

  router.post(
    '/payments',
    ...guard(small),
    wrap(async (req, res) => {
      noStore(res);
      const actor = actorOf(req);
      const payment = await collect.createPayment(
        bodyObject(req) as unknown as CreatePaymentInput,
        actor,
      );
      res.status(201).json(payment);
    }),
  );

  router.get(
    '/payments/:id',
    authenticate,
    wrap(async (req, res) => {
      noStore(res);
      actorOf(req);
      res.json(await collect.getPayment(param(req, 'id')));
    }),
  );

  router.post(
    '/payments/:id/approve',
    ...guard(small),
    wrap(async (req, res) => {
      noStore(res);
      res.json(await collect.approve(param(req, 'id'), actorOf(req)));
    }),
  );

  router.post(
    '/payments/:id/reject',
    ...guard(small),
    wrap(async (req, res) => {
      noStore(res);
      const actor = actorOf(req);
      res.json(await collect.reject(param(req, 'id'), bodyObject(req).reason as string, actor));
    }),
  );

  router.post(
    '/payments/:id/cancel',
    ...guard(small),
    wrap(async (req, res) => {
      noStore(res);
      res.json(await collect.cancel(param(req, 'id'), actorOf(req)));
    }),
  );

  router.post(
    '/reconcile',
    ...guard(large),
    wrap(async (req, res) => {
      noStore(res);
      const actor = actorOf(req);
      const body = bodyObject(req);
      if (body.apply !== undefined && typeof body.apply !== 'boolean') {
        throw invalid('apply must be true or false.', { field: 'apply' });
      }
      res.json(await collect.reconcile(body.csv as string, { apply: body.apply === true, actor }));
    }),
  );

  router.get(
    '/stats',
    authenticate,
    wrap(async (req, res) => {
      noStore(res);
      actorOf(req);
      res.json(await collect.stats());
    }),
  );

  // Drop-in: errors raised above are formatted here. Apps can also mount it themselves.
  router.use(upiErrorHandler);
  return router;
}
