# @settleupi/core

The framework-agnostic part of [SettleUPI](../../README.md). It has no dependencies and runs in Node, browsers and React Native (Hermes). The server, React and React Native packages are all built on it.

It covers:

- UPI payment links and QR codes;
- UTR checks;
- the payment status machine;
- bank-statement parsing and reconciliation;
- a typed HTTP client for the SettleUPI router.

SettleUPI never moves money and never confirms a payment by itself. The UTR a payer types is only a claim. A payment is approved when a person approves it, or when the same UTR shows up in your bank statement with the exact amount.

## Install

```sh
npm install @settleupi/core
```

It ships both ESM and CommonJS, with TypeScript types.

## Money is always integer paise

Every amount in SettleUPI is a whole number of paise (₹1 = 100 paise). That avoids floating-point rounding errors.

```ts
import { toPaise, formatInr, paiseToAmountString, assertAmountPaise } from '@settleupi/core';

toPaise('499.50'); // 49950
toPaise(1200); // 120000
formatInr(123456); // "₹1,234.56"
formatInr(99900); // "₹999"
formatInr(1_00_000_00); // "₹1,00,000" (Indian digit grouping)
paiseToAmountString(49950); // "499.50" (the form UPI links use)
assertAmountPaise(50); // throws VALIDATION_ERROR: the minimum is ₹1
```

`toPaise` rejects more than two decimals, negative values and anything that is not a number.

## UPI links and QR codes

```ts
import { buildUpiUri, buildAppUri, qrSvg } from '@settleupi/core';

const uri = buildUpiUri({
  payeeVpa: 'demo.store@okaxis',
  payeeName: 'Demo Store',
  amountPaise: 49950,
  note: 'Order STLTH35W1ZEF',
});
// upi://pay?pa=demo.store%40okaxis&pn=Demo%20Store&am=499.50&cu=INR&tn=Order%20STLTH35W1ZEF

buildAppUri('phonepe', uri); // the same link, opened in PhonePe
const svg = qrSvg(uri, { size: 240, title: 'Scan to pay ₹499.50' }); // a standalone <svg> string
```

- Names and notes are cleaned up before they go into the link. Several UPI apps decline a link that contains emoji or unusual symbols.
- The `tr` reference is added only when you pass a `merchantCode`. Apps may decline `tr` when the payee is a personal UPI ID.
- `parseUpiUri` does the reverse.
- `qrMatrix` and `qrPath` give you the raw QR modules, so you can draw the code yourself.
- The QR code is generated locally. Nothing is sent to a third-party service.

## UTRs and UPI IDs

```ts
import { isValidUtr, normalizeUtr, extractUtrCandidates, isValidVpa } from '@settleupi/core';

isValidUtr('4123 4567 8901'); // true (spaces and dashes are ignored)
normalizeUtr('4123-4567-8901'); // "412345678901"
extractUtrCandidates('UPI/CR/526100523645/VIKRAM SINGH'); // ["526100523645"]
isValidVpa('demo.store@okaxis'); // true
```

## Payment status machine

```
created ──▶ submitted ──▶ approved
   │            └──────▶ rejected
   ├──▶ approved   (you saw the money without a UTR)
   ├──▶ cancelled
   └──▶ expired
```

A `submitted` payment can't be cancelled or expire, because the payer may already have paid. Once it has a UTR, a person has to decide it.

```ts
import { canTransition, assertTransition, effectiveStatus, STATUS_LABELS } from '@settleupi/core';

canTransition('submitted', 'cancelled'); // false
assertTransition('approved', 'rejected'); // throws INVALID_TRANSITION (409)
effectiveStatus({ status: 'created', expiresAt: '2020-01-01T00:00:00Z' }); // "expired"
STATUS_LABELS.submitted; // "Payment to verify"
```

## Bank statements and reconciliation

`parseStatementCsv` reads the CSV export from most Indian banks. It finds the date, narration and credit columns by their header names, and it copes with:

- a preamble before the header row;
- a separate "Cr/Dr" column;
- amounts like `1,200.00`.

`reconcile` then compares the credits with your payments.

```ts
import { parseStatementCsv, reconcile } from '@settleupi/core';

const statement = parseStatementCsv(csvText);
const report = reconcile(payments, statement.lines);

report.results; // one per payment waiting for verification:
//   outcome 'matched' | 'amount_mismatch' | 'not_found'
report.alreadyApproved; // credits for payments approved earlier
report.unmatchedCredits; // money that arrived with no payment waiting for it
statement.skipped; // rows that looked like data but couldn't be read
```

A payment counts as `matched` only when its UTR appears on a credit row with exactly the expected amount. A different amount is reported as `amount_mismatch` and is never approved automatically. Each statement line can match only one payment.

## HTTP client

This client talks to a server that mounts `createUpiRouter` from `@settleupi/server`. It uses the global `fetch`, so it works in browsers, Node 18+ and React Native.

```ts
import { createUpiClient, isSettleUpiError } from '@settleupi/core';

const client = createUpiClient({
  baseUrl: 'https://shop.example.com/api/upi',
  getToken: () => localStorage.getItem('token'), // merchant routes only
});

const payment = await client.createPayment({ amountPaise: 49950, note: 'Order 1042' });

try {
  await client.submitUtr(payment.slug, { utr: '412345678901' });
} catch (err) {
  if (isSettleUpiError(err) && err.code === 'UTR_ALREADY_USED') {
    // show a friendly message
  }
}
```

| Payer side (no auth)       | Merchant side (bearer token)                                           |
| -------------------------- | ---------------------------------------------------------------------- |
| `getPublicPayment(slug)`   | `listPayments(query?)`, `getPayment(id)`, `getStats()`                 |
| `submitUtr(slug, { utr })` | `createPayment(input)`                                                 |
| `qrSvgUrl(slug)`           | `approvePayment(id)`, `rejectPayment(id, reason)`, `cancelPayment(id)` |
|                            | `reconcile({ csv, apply? })` (a preview unless `apply: true`)          |

Requests time out after 15 seconds by default (`timeoutMs`).

## Errors

Every failure is an `SettleUpiError` with a stable `code`, an HTTP `status`, and optional `details`. Use `isSettleUpiError(err)` to check for one. It works across bundles and after JSON transport, where `instanceof` would fail.

| Code                 | HTTP |
| -------------------- | ---- |
| `VALIDATION_ERROR`   | 400  |
| `UNAUTHORIZED`       | 401  |
| `FORBIDDEN`          | 403  |
| `NOT_FOUND`          | 404  |
| `INVALID_TRANSITION` | 409  |
| `UTR_ALREADY_USED`   | 409  |
| `CONFLICT`           | 409  |
| `PAYMENT_EXPIRED`    | 410  |
| `RATE_LIMITED`       | 429  |
| `NETWORK_ERROR`      | 0    |
| `INTERNAL_ERROR`     | 500  |

## License

MIT
