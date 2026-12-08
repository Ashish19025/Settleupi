# UPI links and app behaviour

UPI deep links are simple on paper and fussy in practice. These are the choices
SettleUPI makes and why. App behaviour changes without notice, so treat this page
as field notes and test with the apps your customers use.

## The link SettleUPI builds

```
upi://pay?pa=demo.store%40okaxis&pn=Demo%20Store&am=499.00&cu=INR&tn=STL7F3K2Q9MA
```

| Field | Meaning                        | SettleUPI's rule                                                                    |
| ----- | ------------------------------ | ----------------------------------------------------------------------------------- |
| `pa`  | payee UPI ID                   | required, lower-cased, format-checked                                               |
| `pn`  | payee name                     | required, max 50 chars, plain characters only                                       |
| `am`  | amount in rupees, 2 decimals   | from integer paise; left out for "payer types the amount"                           |
| `cu`  | currency                       | always `INR`                                                                        |
| `tn`  | note shown to the payer        | the server sends the reference, then your note; max 80 chars, plain characters only |
| `mc`  | merchant category code         | **only** when you set a 4-digit code for a registered merchant UPI ID               |
| `tr`  | merchant transaction reference | **only** together with `mc`                                                         |

## Why so minimal

- **Emoji and unusual symbols** in `pn` or `tn` are a common reason apps refuse a
  link ("declined for security reasons"). `sanitizeUpiText` strips them and
  normalises accents (`Café` → `Cafe`).
- **`mc` and `tr` on a personal UPI ID** can make an app treat the request as a
  merchant payment and decline it. SettleUPI sends them only when you configure a
  merchant code.
- **Keep `pn` the same as the name on the bank account.** Some apps warn the
  payer when the names differ.

## Opening a specific app

`buildAppUri(app, uri)` swaps the scheme so a button opens one app directly:

| App        | Scheme          |
| ---------- | --------------- |
| any        | `upi://pay`     |
| Google Pay | `tez://upi/pay` |
| PhonePe    | `phonepe://pay` |
| Paytm      | `paytmmp://pay` |

A generic `upi://pay` link lets the phone show its own app chooser, which is the
safest default.

## Platform notes

- **Desktop browsers** cannot open UPI links. The checkout shows a QR code for
  scanning with a phone, and the pay buttons are intended for mobile.
- **Android 11+** hides installed apps from `Linking.canOpenURL` unless the app
  declares a `<queries>` entry for the `upi` scheme. Without it, `canOpenURL` may
  return `false` even when a UPI app is installed. See
  `packages/react-native/README.md` and the Expo example's config plugin.
- **iOS** requires the schemes you query to be listed in
  `LSApplicationQueriesSchemes`.
- **In-app browsers** (Instagram, some mail apps) may block custom schemes. The
  QR code and the "copy UPI ID" button are the fallback.

## Finding the UTR

Tell payers where to look; it is the step people get stuck on:

- the payment's details screen in their UPI app ("UPI transaction ID",
  "UPI Ref No.", "UTR" — the name varies by app);
- the bank SMS for the debit.

It is always 12 digits. `normalizeUtr` removes spaces and dashes people paste in.
