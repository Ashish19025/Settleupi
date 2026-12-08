# Roadmap and ideas

Things that would fit SettleUPI's scope (collect and reconcile, never move money).
Open an issue before starting on one so we can agree on the shape.

## Next

- **Webhooks out.** Call the merchant's own URL when a payment is approved, signed
  with HMAC, with retries — so a shop can mark an order paid automatically after
  the merchant (or a statement match) approves it.
- **Multiple payees.** Pick the receiving UPI ID per payment, for merchants with
  more than one bank account.
- **Fixed-amount links that can be paid many times** (a "pay ₹199 for the
  workshop" link), each payment tracked separately.
- **Saved statement mappings** for banks whose headers are not recognised.

## Later

- XLSX statement upload (today: save as CSV).
- Partial payments and top-ups on one request.
- Export approved payments as CSV for accounting.
- More languages in the checkout UI (Hindi first).
- A `@settleupi/next` helper for the App Router.

## Out of scope

- Payouts, refunds or anything that sends money.
- Talking to banks, NPCI or PSP APIs, or scraping bank websites.
- Storing card or bank-account numbers.
