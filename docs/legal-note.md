# What SettleUPI is — and is not

_This is not legal advice. It explains the design choices so you can talk to
your own adviser with the right facts._

## What it does

- Creates **payment requests** that point at **your own** UPI ID: a `upi://pay`
  link and a QR code with the amount and a reference.
- Lets the payer tell you the UTR of the payment they made.
- Helps **you** decide whether the money arrived — by hand, or by matching your
  own bank statement.

## What it never does

- It never receives, holds, routes or pays out money. Money goes from the payer's
  bank account straight to yours over UPI; SettleUPI never sees it.
- It never talks to a bank, NPCI or a payment app. There is no API key, no
  webhook and no settlement.
- It never approves a payment because a payer said so.

Because it does not handle funds, SettleUPI is a **bookkeeping and reconciliation
tool**, not a payment aggregator or a payment gateway. Payment aggregators and
gateways in India are regulated by the Reserve Bank of India; if you want to
collect money on behalf of other businesses, or to get automatic payment
confirmations, use a licensed provider instead.

## Things to check for your own setup

- **Personal vs business UPI IDs.** Many banks and UPI apps expect business
  collections to go to a merchant or current account. If you sell regularly,
  ask your bank for a merchant UPI ID. SettleUPI supports the merchant category code
  (`mc`) field for registered merchant IDs.
- **Limits.** Your bank and the payer's app set per-transaction and daily UPI
  limits. SettleUPI's own maximum amount is a safety check, not a promise that a
  payment of that size will go through.
- **Data.** SettleUPI stores the payer's name, contact (if you collect it), UTR and
  amounts in your database. You are responsible for that data under the laws that
  apply to you — collect only what you need and set a retention period.
- **Statements.** Statement files are uploaded only to **your** SettleUPI server and
  are parsed in memory; the API does not store the file. Delete exports from your
  downloads folder when you are done with them.
- **Taxes and invoices.** SettleUPI does not create tax invoices.

## Trademarks

UPI, BHIM and NPCI are trademarks of the National Payments Corporation of India.
Google Pay, PhonePe and Paytm are trademarks of their owners. SettleUPI is not
affiliated with or endorsed by any of them; app names are used only to describe
compatibility.
