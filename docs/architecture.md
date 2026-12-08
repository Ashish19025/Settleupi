# Architecture

SettleUPI is a set of layers you can take whole or in part. Each layer only depends
on the ones below it.

```
 ┌──────────────────────┐   ┌──────────────────────────┐   ┌───────────────────────┐
 │ apps/dashboard       │   │ your web app             │   │ your mobile app       │
 │ (Vite + React)       │   │ + @settleupi/react          │   │ + @settleupi/react-native│
 └─────────┬────────────┘   └────────────┬─────────────┘   └──────────┬────────────┘
           │        HTTP (JSON) via createUpiClient() from @settleupi/core │
           ▼                             ▼                              ▼
 ┌──────────────────────────────────────────────────────────────────────────────────┐
 │ apps/api  (or your own Express app)                                              │
 │   your auth  →  createUpiRouter(collect)  from @settleupi/server                     │
 │                   └─ UpiCollect service  →  UpiStore (PostgresStore | MemoryStore)│
 └──────────────────────────────────────┬───────────────────────────────────────────┘
                                        ▼
                                 PostgreSQL 16
```

## The payment lifecycle

```
            createPayment                         merchant approves
 (none) ───────────────▶ created ──submitUtr──▶ submitted ─────────────▶ approved
                           │  │                    │   ▲
                           │  │                    │   └── or a statement row with the same
                           │  │                    │       UTR and the exact amount (reconcile)
                           │  │                    └──────────────────▶ rejected
                           │  └── merchant cancels ─────────────────▶ cancelled
                           └───── expiresAt passes ─────────────────▶ expired
```

- `approved`, `rejected`, `cancelled` and `expired` are final. The allowed moves
  live in one table in `packages/core/src/status.ts`, and every layer checks it.
- A payer can submit **one** UTR per payment. A UTR can belong to only one payment
  that is `submitted` or `approved` (a partial unique index in Postgres), so the
  same bank transfer cannot settle two orders.
- Expiry is applied lazily: the first read or action after `expiresAt` moves a
  `created` payment to `expired` and records an event. The API also sweeps stale
  payments every five minutes so lists and stats stay accurate.
- Every change writes a row to `settleupi_payment_events` with who did it (`payer`,
  `system`, or the merchant's id). The dashboard shows it as a timeline.

## Why the payer types a UTR

A plain `upi://pay` link to a personal or small-business UPI ID gives the
merchant **no callback**. The payer's app talks to the payer's bank; nothing
reaches your server. The only shared fact both sides can see is the UTR (the
12-digit UPI reference number) that appears in the payer's app and in the
merchant's bank statement.

So SettleUPI treats a submitted UTR as a _claim_ and gives the merchant two ways to
confirm it:

1. **Manual** — check the bank app, then click Approve.
2. **Statement reconcile** — upload the bank's CSV export. Rows are matched by
   UTR; a payment is approved only when a **credit** row has the same UTR and the
   **exact** amount. Mismatched amounts and missing UTRs are shown, never
   approved. Credits no payment claimed are listed too.

If you need automatic confirmation, you need a licensed payment aggregator and
its webhooks — that is a different product, on purpose.

## Packages

| Package                   | Runs in           | Depends on                          |
| ------------------------- | ----------------- | ----------------------------------- |
| `@settleupi/core`         | anywhere (ES2020) | `qrcode`                            |
| `@settleupi/server`       | Node.js 20+       | core, `express` (peer), `pg` (peer) |
| `@settleupi/react`        | browser / SSR     | core, `react` (peer)                |
| `@settleupi/react-native` | React Native      | core, `react-native-svg` (peer)     |

`@settleupi/core` holds everything that must behave the same everywhere: amount
handling in integer paise, UPI link building and parsing, QR rendering without
a network call, UTR validation, statement CSV parsing, the status machine, the
error codes, and the typed HTTP client. The UI packages never call `fetch`
directly; they go through `createUpiClient`, so error codes survive the network
hop (`UTR_ALREADY_USED` on the server is `UTR_ALREADY_USED` in your component).

## HTTP surface

Public routes need no login; they only ever return the `PublicPayment` shape,
which hides the internal id, the customer's contact, metadata and the UTR.

| Method | Path                            | Who      |
| ------ | ------------------------------- | -------- |
| GET    | `/public/payments/:slug`        | payer    |
| POST   | `/public/payments/:slug/utr`    | payer    |
| GET    | `/public/payments/:slug/qr.svg` | payer    |
| GET    | `/payments`                     | merchant |
| POST   | `/payments`                     | merchant |
| GET    | `/payments/:id`                 | merchant |
| POST   | `/payments/:id/approve`         | merchant |
| POST   | `/payments/:id/reject`          | merchant |
| POST   | `/payments/:id/cancel`          | merchant |
| POST   | `/reconcile`                    | merchant |
| GET    | `/stats`                        | merchant |

Errors are always `{ "error": { "code", "message", "details?" } }` with an HTTP
status taken from `ERROR_HTTP_STATUS` in core.

The demo API adds `POST /auth/login`, `GET /auth/me`, `GET|PUT /settings` and
`GET /health`.

## Concurrency

Status changes in `PostgresStore` are conditional updates
(`UPDATE … WHERE id = $1 AND status = $2`). If two people press Approve at the
same moment, one update matches and the other gets a conflict error. UTR
uniqueness is enforced by the database index, not by a read-then-write check.

## Deploying beyond your laptop

The Compose file binds every port to `127.0.0.1`. Before exposing SettleUPI:

- put it behind HTTPS (the session token travels in a header);
- set a long random `SESSION_SECRET` and a strong `ADMIN_PASSWORD`;
- set `TRUST_PROXY` to the number of proxies in front of the API so rate limiting
  sees real client IPs;
- back up the Postgres volume.

The API keeps rate-limit counters in memory, so run one instance, or swap in a
shared store (for example Redis) for `express-rate-limit`.
