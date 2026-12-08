# SettleUPI

**Open-source UPI collect & reconcile toolkit.** Ask for a UPI payment with a
link and a QR code, let the payer submit their 12-digit UTR, and confirm it by
hand or by matching your bank statement. Money goes straight from the payer to
**your own UPI ID** — SettleUPI never holds, routes or moves funds.

It comes in two shapes:

- **A self-hosted app** — an API, a merchant dashboard and a Postgres database
  that start with one `docker compose up`.
- **Libraries** you install into your own product — a framework-agnostic core,
  an Express module, and ready-made checkout UI for **React (web)** and
  **React Native (mobile)**.

> SettleUPI is a bookkeeping and reconciliation tool, not a payment gateway or
> aggregator. Read [docs/legal-note.md](docs/legal-note.md) before using it for
> a business.

<table>
  <tr>
    <td width="68%"><img src="docs/screenshots/overview.png" alt="Merchant dashboard overview with payment totals and payments waiting for verification"></td>
    <td width="32%"><img src="docs/screenshots/pay.png" alt="Payer checkout page with amount, UPI QR code and the UTR form"></td>
  </tr>
  <tr>
    <td align="center"><em>Merchant dashboard</em></td>
    <td align="center"><em>Payer checkout (phone)</em></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/reconcile.png" alt="Reconcile page matching UTRs from a bank statement CSV against payments"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><em>Reconcile a bank statement: exact matches can be approved in one click; amount mismatches never are</em></td>
  </tr>
</table>

More: [payments list](docs/screenshots/payments.png). All data in the
screenshots is made-up demo data.

## Contents

- [How it works](#how-it-works)
- [Quick start (Docker)](#quick-start-docker)
- [Packages](#packages)
- [Use the libraries](#use-the-libraries)
  - [@settleupi/core](#settleupicore)
  - [@settleupi/server](#settleupiserver)
  - [@settleupi/react](#settleupireact)
  - [@settleupi/react-native](#settleupireact-native)
- [HTTP API](#http-api)
- [Develop](#develop)
- [Documentation](#documentation)
- [Security](#security)
- [License](#license)

## How it works

```
merchant                     payer                         bank statement
   │ create payment ₹499         │                                │
   ├────────────────────────────►│ opens /pay/<slug>              │
   │                             │ scans QR / taps "Pay with UPI" │
   │                             │ pays your UPI ID in their app  │
   │                             │ types the 12-digit UTR         │
   │◄──────── status: submitted ─┤                                │
   │ approve by hand  ── or ──  upload statement CSV ────────────►│
   │                              UTR + exact amount on a credit  │
   │◄──────── status: approved ───────────────────────────────────┘
```

A payment moves through a small state machine:

```
created ──► submitted ──► approved
   │            └──────► rejected
   ├──► approved   (merchant saw the money without a UTR)
   ├──► cancelled
   └──► expired    (default 48 h after creation)
```

`approved`, `rejected`, `cancelled` and `expired` are final. Every change is
written to an audit trail of events. Amounts are always
**integer paise** (`49900` = ₹499.00) so there is no floating-point rounding.

Only an unpaid (`created`) link expires. Once the payer has sent a UTR it waits
for you, however long that takes. An expired link can't be approved, even if the
money turns up later: create a new payment for the same amount and approve that
one by hand.

Nothing is ever approved automatically from what the payer types. Approval is
either a person pressing **Approve**, or a statement line that carries the same
UTR **and** exactly the expected amount on a **credit** row.

## Quick start (Docker)

You need Docker Desktop (or Docker Engine with Compose v2).

```bash
git clone <your-fork-url> settleupi
cd settleupi
cp .env.example .env
```

Fill in `.env`:

| Variable            | What it is                                                         |
| ------------------- | ------------------------------------------------------------------ |
| `ADMIN_PASSWORD`    | Dashboard password, at least 8 characters                          |
| `SESSION_SECRET`    | At least 32 random characters (command in `.env.example`)          |
| `PAYEE_VPA`         | The UPI ID payers send money to (editable later in Settings)       |
| `PAYEE_NAME`        | The name shown to payers — keep it the same as on the bank account |
| `POSTGRES_PASSWORD` | Local database password                                            |
| `CORS_ORIGIN`       | Only if another site calls the API from a browser                  |

Then:

```bash
docker compose up --build -d
```

| Open                  | What                              |
| --------------------- | --------------------------------- |
| http://localhost:8080 | Merchant dashboard                |
| http://localhost:4000 | API (`/health` for a quick check) |

Both ports bind to `127.0.0.1` only. Stop with `docker compose down`; add `-v`
to delete the database too.

### First run, step by step

1. Open http://localhost:8080 and sign in with `ADMIN_PASSWORD`.
2. **Settings** — check the UPI ID and name payers will see. Changes apply to
   new payments; existing links keep the payee they were created with.
3. **New payment** — enter an amount (and a note or customer if you like). You
   get a reference such as `STL7F3K2Q9MA` and a payer link `/pay/<slug>`.
4. Open the payer link on your phone, or in another browser window. It shows
   the QR code, "Pay with UPI" buttons and a box for the UTR. Type any 12
   digits, for example `412345678901`. The payment becomes **submitted**.
5. Back in the dashboard, open the payment and press **Approve** (or
   **Reject** with a reason). The payer page updates within a few seconds.

**Try reconciliation with demo data.** The seed script adds a handful of
submitted payments and prints a bank statement that goes with them:

```bash
docker compose exec api node apps/api/dist/seed.js
docker compose cp api:/app/apps/api/demo/sample-statement.csv ./sample-statement.csv
```

On the **Reconcile** page, choose `sample-statement.csv` and press
**Preview**. Nothing changes yet: every submitted payment is sorted into
_matched_, _amount mismatch_ or _not found_, and credits that belong to no
payment are listed apart. **Approve N matched** approves only the exact
matches. Preview the same file again and those credits move to _Already
approved_ instead of looking like unknown money.

The seed refuses to run twice on the same database. Use
`docker compose down -v` for a clean start.

## Packages

| Package                                            | What it is                                                                                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@settleupi/core`](packages/core)                 | UPI links, QR SVG, UTR/VPA checks, paise maths, state machine, statement parser, reconciler, typed HTTP client. No runtime dependencies on a framework. |
| [`@settleupi/server`](packages/server)             | Express router + Postgres and in-memory stores. Mount it in your own API.                                                                               |
| [`@settleupi/react`](packages/react)               | Web checkout components and hook.                                                                                                                       |
| [`@settleupi/react-native`](packages/react-native) | Mobile checkout components, app picker and hook.                                                                                                        |
| [`apps/api`](apps/api)                             | The standalone API used by Docker (login, settings, the router).                                                                                        |
| [`apps/dashboard`](apps/dashboard)                 | The merchant dashboard (Vite + React, served by nginx).                                                                                                 |
| [`examples/expo-checkout`](examples/expo-checkout) | A minimal Expo app using the React Native package.                                                                                                      |

## Use the libraries

The packages are not on npm yet. Until they are, build them here and install
from the folder (`npm install ../settleupi/packages/core`) or with `npm pack`.

### @settleupi/core

```ts
import {
  toPaise,
  formatInr,
  buildUpiUri,
  qrSvg,
  isValidUtr,
  parseStatementCsv,
  reconcile,
  createUpiClient,
} from '@settleupi/core';

const amountPaise = toPaise('499'); // 49900
formatInr(amountPaise); // "₹499.00"

const uri = buildUpiUri({
  payeeVpa: 'demo.store@okaxis',
  payeeName: 'Demo Store',
  amountPaise,
  note: 'STL7F3K2Q9MA',
});
// upi://pay?pa=demo.store%40okaxis&pn=Demo%20Store&am=499.00&cu=INR&tn=STL7F3K2Q9MA

const svg = qrSvg(uri); // a self-contained <svg> string

isValidUtr('412345678901'); // true

const statement = parseStatementCsv(csvText);
const report = reconcile(payments, statement.lines);
// report.results[i].outcome: 'matched' | 'amount_mismatch' | 'not_found' (submitted payments)
// report.alreadyApproved: credits of payments approved earlier (overlapping statements)
// report.unmatchedCredits: credits with no payment at all
```

`buildUpiUri` sends only `pa`, `pn`, `am`, `cu` and `tn` by default. It adds
`mc` and `tr` only when you pass a 4-digit `merchantCode` for a registered
merchant UPI ID — personal IDs often decline them. Leave out `amountPaise` to
let the payer type the amount.

Main exports:

| Area       | Exports                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Money      | `toPaise`, `paiseToAmountString`, `formatInr`, `assertAmountPaise`, `MIN_AMOUNT_PAISE`                                  |
| UPI links  | `buildUpiUri`, `parseUpiUri`, `buildAppUri`, `sanitizeUpiText`, `UPI_APPS`                                              |
| QR         | `qrSvg`, `qrMatrix`, `qrPath`                                                                                           |
| IDs        | `normalizeUtr`, `isValidUtr`, `extractUtrCandidates`, `normalizeVpa`, `isValidVpa`, `generateReference`, `generateSlug` |
| Status     | `PAYMENT_STATUSES`, `canTransition`, `assertTransition`, `isTerminal`, `effectiveStatus`, `STATUS_LABELS`               |
| Statements | `parseStatementCsv`, `parseCsv`, `reconcile`                                                                            |
| Client     | `createUpiClient` — every route in [HTTP API](#http-api), typed                                                         |
| Errors     | `SettleUpiError`, `isSettleUpiError`, `ERROR_HTTP_STATUS`                                                               |

The client:

```ts
const upi = createUpiClient({
  baseUrl: 'https://shop.example.com/api/upi',
  getToken: () => localStorage.getItem('token'), // merchant routes only
});

await upi.getPublicPayment(slug); // payer side, no auth
await upi.submitUtr(slug, { utr: '412345678901' });
await upi.createPayment({ amountPaise: 49900, note: 'Order 1042' });
await upi.reconcile({ csv, apply: false }); // preview; apply: true approves matches
```

Errors come back as `SettleUpiError` with a `code` (`VALIDATION_ERROR`,
`NOT_FOUND`, `INVALID_TRANSITION`, …) and the HTTP status.

### @settleupi/server

Add UPI collect to an existing Express API. You bring the login; SettleUPI brings
the payment rules, the storage and the routes.

```bash
npm install @settleupi/server @settleupi/core express pg
```

```ts
import express from 'express';
import pg from 'pg';
import { createUpiCollect, createUpiRouter, PostgresStore, migrate } from '@settleupi/server';
import type { ActorRequest } from '@settleupi/server';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await migrate(pool); // creates settleupi_payments + settleupi_payment_events, safe to run on every boot

const collect = createUpiCollect({
  store: new PostgresStore(pool),
  payee: { vpa: 'demo.store@okaxis', name: 'Demo Store' }, // or a function, read on every create
  defaultExpiryMinutes: 2880,
});

const app = express();
app.use(
  '/api/upi',
  createUpiRouter(collect, {
    // Your own auth. Reject with 401, or set req.settleupiActor to the user's id.
    authenticate: (req, res, next) => {
      const user = yourSessionLookup(req);
      if (!user)
        return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in' } });
      (req as ActorRequest).settleupiActor = user.id;
      next();
    },
  }),
);

// Expire unpaid links in the background (status is also checked on every read).
setInterval(() => collect.expireStale().catch(console.error), 5 * 60_000);
```

| Piece                                                                                | Notes                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createUpiCollect(opts)`                                                             | The service: `createPayment`, `getPayment`, `listPayments`, `submitUtr`, `approve`, `reject`, `cancel`, `reconcile`, `stats`, `expireStale`. Use it directly without HTTP if you like. |
| `createUpiRouter(collect, { authenticate, getActor?, jsonLimit?, reconcileLimit? })` | Public payer routes skip `authenticate`; merchant routes require it. Bodies: 32 kB; statements 3 MB (the CSV inside may be up to 2 MB).                                                |
| `PostgresStore(pool)`                                                                | Production store. Status changes are conditional updates in a transaction, and a unique index stops one UTR being used for two live payments.                                          |
| `MemoryStore()`                                                                      | For tests and demos. Same behaviour, nothing persisted.                                                                                                                                |
| `migrate(pool, { directory?, scope? })`                                              | Applies the bundled SQL under an advisory lock, so several instances can boot together.                                                                                                |
| `upiErrorHandler`                                                                    | Turns errors into the JSON error shape below (the router already uses it).                                                                                                             |

The library adds no rate limiting or CORS, so they can match the rest of your
API. Put a limiter in front of `POST /public/payments/:slug/utr` at least;
[`apps/api/src/app.ts`](apps/api/src/app.ts) shows one way with
`express-rate-limit`.

### @settleupi/react

A ready-made checkout page for the web, plus the pieces it is built from. No UI
library, and the QR code is drawn locally (no third-party QR service).

```sh
npm install @settleupi/react @settleupi/core
```

```tsx
import '@settleupi/react/styles.css';
import { UpiCheckout } from '@settleupi/react';

export function PayPage({ slug }: { slug: string }) {
  return (
    <UpiCheckout
      slug={slug}
      baseUrl="/api" // a server that mounts createUpiRouter
      onStatusChange={(status) => console.log('payment is now', status)}
    />
  );
}
```

`UpiCheckout` shows the payee, amount and reference, the QR code, "Pay with UPI
app" buttons (phones only; desktop shows the QR), a copy-UPI-ID button, the UTR
form, and the screen that follows (waiting, paid, rejected, expired, cancelled).
It polls every `pollMs` (default 5 s) while the payment is open, skips polls
while the tab is hidden, and stops once the payment reaches a final state.

| Export               | What it is                                                                  |
| -------------------- | --------------------------------------------------------------------------- |
| `UpiCheckout`        | The full payer page. Takes `slug` and either `client` or `baseUrl`          |
| `UpiQrCode`          | SVG QR for a `upi://` link                                                  |
| `UpiPayButton`       | Deep-link button; `app` is `any`, `gpay`, `phonepe` or `paytm`              |
| `UtrForm`            | 12-digit UTR input with inline checks and friendly server errors            |
| `PaymentStatusBadge` | Coloured status label                                                       |
| `CopyButton`         | Clipboard button with a "Copied" confirmation                               |
| `useUpiPayment`      | The hook behind the page: `{ payment, loading, error, submitUtr, refresh }` |

**Theming:** every class starts with `stl-` and every colour is a CSS
variable, so you can restyle it without forking:

```css
:root {
  --stl-accent: #0b7285;
  --stl-radius: 8px;
}
```

Dark mode follows the system setting. Add the class `stl-dark` or `stl-light`
to force one. All props and variables are listed in
[packages/react/README.md](packages/react/README.md).

### @settleupi/react-native

```bash
npm install @settleupi/react-native @settleupi/core react-native-svg
```

```tsx
import { UpiCheckout } from '@settleupi/react-native';
import * as Clipboard from 'expo-clipboard';

export function PayScreen({ slug }: { slug: string }) {
  return (
    <UpiCheckout
      slug={slug}
      baseUrl="https://shop.example.com/api/upi"
      copyToClipboard={(text) => Clipboard.setStringAsync(text)}
      onStatusChange={(status) => console.log(status)}
    />
  );
}
```

`UpiCheckout` shows the amount, the QR code, pay buttons for the installed UPI
apps, the UTR form and a live status badge (it polls every 5 seconds).

Smaller pieces, if you want your own layout:

| Component / hook                          | Props                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `UpiQrCode`                               | `value`, `size = 200`, `foreground`, `background`, `accessibilityLabel`    |
| `UpiPayButton`                            | `uri`, `app = 'any' \| 'gpay' \| 'phonepe' \| 'paytm'`, `label`, `onError` |
| `UpiAppPicker`                            | `uri`, `apps`, `onError`                                                   |
| `UtrForm`                                 | `onSubmit(utr, payerName?)`, `disabled`                                    |
| `PaymentStatusBadge`                      | `status`                                                                   |
| `useUpiPayment(slug, { client, pollMs })` | returns `{ payment, loading, error, submitUtr, refresh }`                  |

Theme with `UpiThemeProvider` and `lightTheme` / `darkTheme`, or pass `theme`
to `UpiCheckout`.

**Native setup.** Android 11+ hides installed apps unless you declare the `upi`
scheme in `<queries>`; iOS needs `LSApplicationQueriesSchemes`. The Expo
example ships a config plugin for Android and the iOS keys in `app.json` — see
[packages/react-native/README.md](packages/react-native/README.md) and
[docs/upi-app-compatibility.md](docs/upi-app-compatibility.md).

## HTTP API

Paths are relative to where the router is mounted (`/api` → stripped by the
dashboard's proxy in Docker, so the API itself serves them at the root).

**Payer routes — no login**

| Method | Path                            | Does                                               |
| ------ | ------------------------------- | -------------------------------------------------- |
| GET    | `/public/payments/:slug`        | Amount, payee, UPI link, status. Nothing private.  |
| POST   | `/public/payments/:slug/utr`    | `{ utr, payerName? }` → status becomes `submitted` |
| GET    | `/public/payments/:slug/qr.svg` | The QR code as SVG                                 |

**Merchant routes — need `Authorization: Bearer <token>`**

| Method | Path                    | Does                                                                                    |
| ------ | ----------------------- | --------------------------------------------------------------------------------------- |
| GET    | `/payments`             | List, newest first. `?status=&q=&limit=&cursor=`                                        |
| POST   | `/payments`             | `{ amountPaise, note?, customerName?, customerContact?, expiresInMinutes?, metadata? }` |
| GET    | `/payments/:id`         | One payment with its event history                                                      |
| POST   | `/payments/:id/approve` | Mark as received                                                                        |
| POST   | `/payments/:id/reject`  | `{ reason }`                                                                            |
| POST   | `/payments/:id/cancel`  | Only before the payer submits a UTR                                                     |
| POST   | `/reconcile`            | `{ csv, apply? }` → match report; `apply: true` approves exact matches only             |
| GET    | `/stats`                | Counts per status and the last 7 days' approved amounts                                 |

The reconcile report has `results` (one per submitted payment), `alreadyApproved`,
`unmatchedCredits`, `skipped` (rows it could not read), `columns` (which
headers it used), `summary` (counts) and `applied` (ids approved by this call).

**Standalone app only — [`apps/api`](apps/api)**

The Docker API wraps the router above with a single-merchant login and
settings. If you mount `@settleupi/server` in your own API, you bring these
yourself.

| Method | Path          | Does                                                                                     |
| ------ | ------------- | ---------------------------------------------------------------------------------------- |
| GET    | `/health`     | `{ ok, db }` — `503` when the database is down                                           |
| POST   | `/auth/login` | `{ password }` → `{ token, expiresAt }`. The token is signed with `SESSION_SECRET`, 12 h |
| GET    | `/auth/me`    | Who the token belongs to and when it expires                                             |
| GET    | `/settings`   | `{ payeeVpa, payeeName, merchantCode, defaultExpiryMinutes }`                            |
| PUT    | `/settings`   | Same shape. Validated; used for payments created from then on                            |

Tokens are not stored on the server, so there is no list of sessions to clear.
Changing `SESSION_SECRET` and restarting the API signs everyone out at once.

Rate limits per IP, per 15 minutes:

| Route                             | Limit              |
| --------------------------------- | ------------------ |
| `POST /auth/login`                | 10 failed attempts |
| `POST /public/payments/:slug/utr` | 20                 |
| Any `/public/...` route           | 1500               |

The public limit is generous on purpose: an open checkout polls every 5 seconds, and
many mobile payers in India share one carrier IP address.

Behind a reverse proxy, set `TRUST_PROXY` (for example `1`) so limits use the
real client IP.

**Errors** always look like this, with the matching HTTP status:

```json
{
  "error": {
    "code": "UTR_ALREADY_USED",
    "message": "This UTR has already been used for another payment."
  }
}
```

| Code                                                 | Status |
| ---------------------------------------------------- | ------ |
| `VALIDATION_ERROR`                                   | 400    |
| `UNAUTHORIZED`                                       | 401    |
| `FORBIDDEN`                                          | 403    |
| `NOT_FOUND`                                          | 404    |
| `INVALID_TRANSITION`, `UTR_ALREADY_USED`, `CONFLICT` | 409    |
| `PAYMENT_EXPIRED`                                    | 410    |
| `RATE_LIMITED`                                       | 429    |
| `INTERNAL_ERROR`                                     | 500    |

## Develop

Requirements: Node 20.11+ and npm 10+. Docker for the database tests.

```bash
npm install
npm run build        # builds core first — the other packages' tests import its dist
npm run typecheck
npm test
npm run build:apps
npm run format:check
```

Run the app without Docker images (database still in Docker):

```bash
# 1. A throwaway Postgres on port 5433 (so it never clashes with a local 5432)
docker run -d --name settleupi-dev-db \
  -e POSTGRES_USER=settleupi -e POSTGRES_PASSWORD=settleupi -e POSTGRES_DB=settleupi \
  -p 127.0.0.1:5433:5432 postgres:16-alpine

# 2. Build the packages once (the apps import their compiled output)
npm install
npm run build

# 3. The dev server does not read .env — export the variables in this shell
export DATABASE_URL=postgres://settleupi:settleupi@localhost:5433/settleupi
export ADMIN_PASSWORD=change-me-please
export SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")

# 4. Start both (two terminals; the second needs no variables)
npm run dev:api        # http://localhost:4000, creates its tables on start
npm run dev:dashboard  # http://localhost:5173, proxies /api to :4000

# Optional: demo data + a matching statement at apps/api/demo/sample-statement.csv
npm run seed -w @settleupi/api
```

The dashboard proxies to `http://localhost:4000` by default; set `SETTLEUPI_API_URL`
to point it at another API. When you are done:
`docker rm -f settleupi-dev-db`.

The Postgres store tests run only when `DATABASE_URL` is set; see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

- [Architecture](docs/architecture.md)
- [Bank statement formats](docs/statement-formats.md)
- [UPI links and app behaviour](docs/upi-app-compatibility.md)
- [Legal note](docs/legal-note.md)
- [Roadmap](docs/roadmap.md)

## Security

Please report vulnerabilities privately — see [SECURITY.md](SECURITY.md).
Never commit a real bank statement or a `.env` file.

## License

[MIT](LICENSE) © SettleUPI contributors. UPI is a trademark of NPCI; Google Pay,
PhonePe and Paytm are trademarks of their owners. SettleUPI is not affiliated with
any of them.
