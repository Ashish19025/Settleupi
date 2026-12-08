# @settleupi/server

Express router, business rules and storage (PostgreSQL or in-memory) for [SettleUPI](../../README.md).

SettleUPI collects and reconciles UPI payments **without ever moving money**. A payer pays your own
UPI ID from their UPI app, types the 12-digit UTR, and you approve it, either by hand or by
uploading a bank-statement CSV that matches UTRs automatically. There are no payouts and nothing
here is a payment gateway.

## Install

```bash
npm install @settleupi/server @settleupi/core express pg
```

`pg` is optional if you only use the in-memory store.

## Quick start

```ts
import express from 'express';
import pg from 'pg';
import { PostgresStore, UpiCollect, createUpiRouter, migrate } from '@settleupi/server';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await migrate(pool); // idempotent: safe on every boot

const collect = new UpiCollect({
  store: new PostgresStore(pool),
  payee: { vpa: 'asha.stores@okaxis', name: 'Asha Stores' },
});

const app = express();
app.use(
  '/upi',
  createUpiRouter(collect, {
    // YOU supply authentication. Reject strangers here; set the actor for the audit trail.
    authenticate: (req, res, next) => {
      if (req.get('authorization') !== `Bearer ${process.env.ADMIN_TOKEN}`) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in first.' } });
        return;
      }
      (req as { settleupiActor?: string }).settleupiActor = 'owner';
      next();
    },
  }),
);
setInterval(() => void collect.expireStale(), 5 * 60_000).unref();
app.listen(4000);
```

The matching typed client lives in `@settleupi/core` (`createUpiClient`).

## The service: `UpiCollect`

| Option                 | Meaning                                                                      |
| ---------------------- | ---------------------------------------------------------------------------- |
| `store`                | A `UpiStore` (`PostgresStore`, `MemoryStore`, or your own).                  |
| `payee`                | `{ vpa, name, merchantCode? }` or a function returning it (read per create). |
| `defaultExpiryMinutes` | Default `2880` (48 h). `0` or `null` = links never expire.                   |
| `referencePrefix`      | Up to 6 letters/digits. Default `STL`.                                       |
| `now`                  | Clock, for tests.                                                            |

Methods: `createPayment`, `getPayment`, `getPublicPayment`, `listPayments`, `submitUtr`,
`approve`, `reject`, `cancel`, `reconcile`, `stats`, `expireStale`, `publicView`.

Rules worth knowing:

- Amounts are integer **paise**, validated with core's `assertAmountPaise`.
- The payee (UPI ID and name) is **copied onto each payment** when created, so changing settings
  never rewrites links you already sent.
- A payment has **one** UTR submission (`created` to `submitted`). A wrong UTR is fixed by
  rejecting and issuing a new link.
- A UTR can back only one payment in status `submitted` or `approved`
  (`UTR_ALREADY_USED`). A rejected payment releases it.
- Expiry is **lazy**: reading or acting on an overdue `created` payment persists `expired`.
  `expireStale()` sweeps the rest; run it on a timer.
- Every change writes a `PaymentEvent` (`actor` is `payer`, `system` or your merchant id).
- `reconcile(csv, { apply, actor })` previews by default. With `apply: true`, each `matched`
  payment (UTR found, exact amount) becomes `approved` and gets **one** event of type
  `reconciled` (no extra `approved` event).
- Lists use opaque cursors over `(createdAt, id)`, newest first, `limit` 1 to 100 (default 20).

## Stores and migrations

```ts
new MemoryStore(); // tests and demos, data lost on restart
new PostgresStore(pool); // pg.Pool, run migrate(pool) first
```

SQL lives in [`migrations/`](./migrations) and ships with the package. `migrate(pool)` applies
files in order inside one transaction guarded by an advisory lock, and records them in
`settleupi_migrations`, so several instances can boot together. Add your own app migrations with
`migrate(pool, { directory, scope: 'myapp' })`.

Concurrency is handled in the database, not in application code:

- Updates are `UPDATE ... WHERE id = $1 AND status = $expected`, so two people approving at once
  cannot both succeed (the loser gets `INVALID_TRANSITION` or `CONFLICT`).
- A partial unique index on `utr WHERE status IN ('submitted','approved')` rejects duplicate
  UTRs atomically (`UTR_ALREADY_USED`).

Implementing another database means implementing the small `UpiStore` interface; the shared
contract suite in `test/store-contract.ts` shows the behaviour to match.

## HTTP routes

Public routes need no authentication. Merchant routes run your `authenticate` middleware first.
`GET /public/payments/:slug/qr.svg` returns `image/svg+xml`; everything else is JSON.

| Method | Path                            | Auth | Body / query                       | Returns             |
| ------ | ------------------------------- | ---- | ---------------------------------- | ------------------- |
| GET    | `/public/payments/:slug`        | no   |                                    | `PublicPayment`     |
| POST   | `/public/payments/:slug/utr`    | no   | `{ utr, payerName? }`              | `PublicPayment`     |
| GET    | `/public/payments/:slug/qr.svg` | no   |                                    | SVG                 |
| GET    | `/payments`                     | yes  | `?status&q&limit&cursor`           | `Page<Payment>`     |
| POST   | `/payments`                     | yes  | `CreatePaymentInput`               | `Payment` (201)     |
| GET    | `/payments/:id`                 | yes  |                                    | `PaymentWithEvents` |
| POST   | `/payments/:id/approve`         | yes  |                                    | `Payment`           |
| POST   | `/payments/:id/reject`          | yes  | `{ reason }` (1 to 200 chars)      | `Payment`           |
| POST   | `/payments/:id/cancel`          | yes  |                                    | `Payment`           |
| POST   | `/reconcile`                    | yes  | `{ csv, apply? }` (CSV up to 2 MB) | `ReconcileResponse` |
| GET    | `/stats`                        | yes  |                                    | `Stats`             |

Errors share one shape, `{ "error": { "code", "message", "details"? } }`. `upiErrorHandler` is
included at the end of the router and exported for your own routes: unknown errors become a
generic `500 INTERNAL_ERROR` (logged, never leaked).

| Code                 | HTTP | When                                                      |
| -------------------- | ---- | --------------------------------------------------------- |
| `VALIDATION_ERROR`   | 400  | bad input, bad JSON, body too large                       |
| `UNAUTHORIZED`       | 401  | no actor after `authenticate`                             |
| `FORBIDDEN`          | 403  | your own code rejects an actor (never sent by the router) |
| `NOT_FOUND`          | 404  | unknown or malformed id / slug                            |
| `INVALID_TRANSITION` | 409  | status does not allow the action                          |
| `UTR_ALREADY_USED`   | 409  | UTR belongs to another submitted/approved payment         |
| `CONFLICT`           | 409  | concurrent change                                         |
| `PAYMENT_EXPIRED`    | 410  | the link has expired                                      |
| `RATE_LIMITED`       | 429  | sent by the demo API's limiter; reuse it in yours         |
| `INTERNAL_ERROR`     | 500  | anything unexpected                                       |

## Security notes

- **You must supply authentication.** The router refuses to act on merchant routes unless
  `authenticate` identifies an actor (it fails closed with 401).
- The `/public/*` routes are open by design. **Rate-limit them** (for example with
  `express-rate-limit`), especially the UTR submission.
- SettleUPI **never verifies money by itself.** A UTR is a payer's claim. Approval is a human decision
  or a match against a bank statement you uploaded. Check your bank before shipping goods.
- Public responses never include the internal id, customer contact, metadata or the UTR.
- All SQL is parameterised. Request bodies are size-limited (32 KB; 3 MB for `/reconcile`, whose CSV may be up to 2 MB) and
  parsed only after authentication succeeds on merchant routes.

## Testing

```bash
npm test -w @settleupi/server                      # memory store + HTTP (no database needed)
docker run -d --rm --name settleupi-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16-alpine
DATABASE_URL=postgres://postgres:test@localhost:55432/postgres npm test -w @settleupi/server
docker stop settleupi-pg-test
```

The PostgreSQL tests run the same store contract as the memory store, plus parallel-approval and
duplicate-UTR races. They are skipped unless `DATABASE_URL` is set, and they TRUNCATE the SettleUPI
tables, so only point them at a throwaway database.

## License

MIT
