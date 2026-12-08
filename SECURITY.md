# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private
reporting instead: open the repository's **Security** tab and choose
**Report a vulnerability**. Include what you found, how to reproduce it, and the
impact you expect. You should hear back within a week.

## Scope

In scope:

- `@settleupi/core`, `@settleupi/server`, `@settleupi/react`, `@settleupi/react-native`
- the demo API (`apps/api`) and dashboard (`apps/dashboard`), including their
  Dockerfiles and `docker-compose.yml`

Especially interesting:

- approving a payment without the merchant's session, or approving one twice
- reusing one UTR for two payments
- reading a payment's private fields (contact, metadata, UTR) through the public routes
- anything that makes the CSV reconcile approve a payment whose money did not arrive
- injection through payment notes, names or statement files (SQL, HTML, SVG, CSV)

## What SettleUPI does and does not protect

SettleUPI **never verifies money by itself**. A payment is approved only when the
merchant approves it, or when a bank statement the merchant uploaded contains a
credit with the same UTR and the exact amount. A payer can type any 12-digit
number; until it is matched, a UTR is a claim, not proof. See
[docs/legal-note.md](docs/legal-note.md).

The demo API uses a single admin password and HMAC-signed session tokens. That is
fine for a self-hosted, single-merchant tool. If you embed `@settleupi/server` in
your own product, bring your own authentication — the router requires you to pass
an `authenticate` middleware for every merchant route.

## Supported versions

Only the latest release receives fixes.
