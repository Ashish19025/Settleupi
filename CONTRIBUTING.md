# Contributing to SettleUPI

Thanks for helping. This is a small project with a few firm rules; reading this
first will save you a review round.

## Ground rules

1. **SettleUPI never moves money.** No payouts, no holding funds, no "send money"
   features. It creates payment requests to the merchant's own UPI ID and helps the
   merchant confirm them. Pull requests that change this will be closed.
2. **Money is always integer paise.** Never a float, never rupees in a variable
   named `amount`. Use `toPaise`, `paiseToAmountString` and `formatInr` from
   `@settleupi/core`.
3. **Approval is a human decision or a statement match.** Nothing may approve a
   payment because a payer said so.
4. **Every behaviour change ships with a test.**

## Setup

You need Node.js 20.11+ (22 recommended) and Docker.

```bash
npm install
npm run build        # core first, then the other libraries
npm run typecheck
npm test
```

Run the Postgres store tests against a throwaway database:

```bash
docker run -d --rm --name settleupi-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16-alpine
DATABASE_URL=postgres://postgres:test@localhost:55432/postgres npm test -w @settleupi/server
docker stop settleupi-pg-test
```

Work on the dashboard with hot reload (API on :4000, dashboard on :5173):

```bash
cp .env.example .env   # set ADMIN_PASSWORD and SESSION_SECRET
docker compose up -d db
npm run dev:api        # in one terminal
npm run dev:dashboard  # in another
```

## Repository layout

| Path                     | What it is                                                     |
| ------------------------ | -------------------------------------------------------------- |
| `packages/core`          | Framework-free logic: amounts, UPI links, QR, UTRs, statements |
| `packages/server`        | Express router + service + Postgres/memory stores              |
| `packages/react`         | Web components (checkout, QR, UTR form) and `useUpiPayment`    |
| `packages/react-native`  | The same components for React Native / Expo                    |
| `apps/api`               | Demo API: admin login, settings, the server router             |
| `apps/dashboard`         | Merchant dashboard + public `/pay/:slug` page                  |
| `examples/expo-checkout` | Expo app that renders a payment with `@settleupi/react-native` |
| `docs/`                  | Architecture, statement formats, UPI app notes, legal note     |

`@settleupi/core` has no dependency on the others; everything else depends on it. If
you change core, rebuild it (`npm run build -w @settleupi/core`) before testing the
packages that use it.

## Adding a bank statement format

Most banks work already because columns are found by name. If yours does not,
add its header names to `ALIASES` in `packages/core/src/statement.ts`, add a test
with a **made-up** sample (never a real statement) in
`packages/core/test/statement.test.ts`, and list the bank in
[docs/statement-formats.md](docs/statement-formats.md).

## Style

Prettier (`npm run format`), TypeScript strict mode, small files. Comment the
_why_ of any rule that is not obvious from the code.

## Commits and pull requests

Small, focused pull requests with a clear description of the behaviour change
and how you tested it. CI must be green.
