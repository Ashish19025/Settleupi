# @settleupi/react

Ready-made React UI for [SettleUPI](../../README.md): a complete UPI checkout page plus the small pieces it is built from. No UI library, no network calls for the QR code, works with server rendering.

SettleUPI never moves money. The payer pays your own UPI ID from their UPI app (QR or deep link), then types the 12-digit UTR. You approve it by hand or by reconciling a bank statement.

## Install

```sh
npm install @settleupi/react @settleupi/core
```

`react` (18 or 19) is a peer dependency. Import the stylesheet once:

```tsx
import '@settleupi/react/styles.css';
```

## Example

```tsx
import '@settleupi/react/styles.css';
import { useParams } from 'react-router-dom';
import { UpiCheckout } from '@settleupi/react';

export function PayPage() {
  const { slug } = useParams();
  return (
    <UpiCheckout
      slug={slug!}
      baseUrl="/api"
      onStatusChange={(status) => console.log('payment is now', status)}
    />
  );
}
```

The server behind `baseUrl` is one that mounts `createUpiRouter` from `@settleupi/server`.

> UPI deep links (the "Pay with UPI app" buttons) only open on phones that have a UPI app. On desktop, `UpiCheckout` hides them and shows the QR code to scan instead.

## Components

### `UpiCheckout`

The full payer page: payee, amount, note and reference, QR, pay buttons, copy-UPI-ID, UTR form and the status screens that follow.

| Prop             | Type                              | Notes                                          |
| ---------------- | --------------------------------- | ---------------------------------------------- |
| `slug`           | `string`                          | The payment's public slug.                     |
| `client`         | `UpiClient`                       | Pass this **or** `baseUrl`.                    |
| `baseUrl`        | `string`                          | Creates a client for you.                      |
| `onStatusChange` | `(status: PaymentStatus) => void` | Fires on load and whenever the status changes. |
| `pollMs`         | `number`                          | Poll interval while open. Default `5000`.      |
| `className`      | `string`                          |                                                |

### `UpiQrCode`

| Prop                      | Type     | Default                    |
| ------------------------- | -------- | -------------------------- |
| `value`                   | `string` | required (a `upi://` link) |
| `size`                    | `number` | `220`                      |
| `title`                   | `string` | `"UPI payment QR code"`    |
| `foreground`/`background` | `string` | `#000000` / `#ffffff`      |
| `className`               | `string` |                            |

### `UpiPayButton`

| Prop        | Type                                      | Default                                       |
| ----------- | ----------------------------------------- | --------------------------------------------- |
| `uri`       | `string`                                  | required                                      |
| `app`       | `'any' \| 'gpay' \| 'phonepe' \| 'paytm'` | `'any'`                                       |
| `children`  | `ReactNode`                               | "Pay with UPI app" / "Pay with Google Pay"... |
| `className` | `string`                                  |                                               |

### `UtrForm`

Normalizes pasted spaces and dashes, validates 12 digits inline, shows the "where to find the UTR" hint, a submitting state, and server errors (`UTR_ALREADY_USED` becomes friendly text).

| Prop        | Type                                                 |
| ----------- | ---------------------------------------------------- |
| `onSubmit`  | `(utr: string, payerName?: string) => Promise<void>` |
| `disabled`  | `boolean`                                            |
| `className` | `string`                                             |

### `PaymentStatusBadge`

`<PaymentStatusBadge status="submitted" />` renders "Payment to verify". Props: `status`, `className`.

### `CopyButton`

Small clipboard button with a "Copied" confirmation. Props: `text`, `children`, `className`.

### `useUpiPayment(slug, { client, pollMs? })`

Returns `{ payment, loading, error, submitUtr, refresh }`. Polls while the status is `created` or `submitted`, stops on a final status, skips polls while the tab is hidden, and ignores responses that arrive after unmount.

## Theming

Every class is prefixed `stl-` and every colour is a CSS variable. Override them anywhere:

```css
:root {
  --stl-accent: #0b7285;
  --stl-radius: 8px;
}
```

| Variable                                           | Purpose                    |
| -------------------------------------------------- | -------------------------- |
| `--stl-font`, `--stl-mono`                         | Font stacks                |
| `--stl-radius`                                     | Corner radius              |
| `--stl-bg`, `--stl-surface`, `--stl-border`        | Backgrounds and borders    |
| `--stl-text`, `--stl-muted`                        | Text                       |
| `--stl-accent`, `--stl-accent-text`, `--stl-focus` | Primary button, focus ring |
| `--stl-success[-bg]`, `--stl-warning[-bg]`         | Status colours             |
| `--stl-danger[-bg]`, `--stl-info[-bg]`             | Status colours             |

Dark mode follows `prefers-color-scheme`. Add `class="stl-dark"` to force dark or `class="stl-light"` to force light.

## License

MIT
