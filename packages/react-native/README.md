# @settleupi/react-native

Ready-made React Native UI for SettleUPI's UPI collect and reconcile flow. The payer opens their own UPI app (GPay, PhonePe, Paytm...) or scans a QR, pays the merchant's UPI ID, then types the 12-digit UTR. SettleUPI never moves money; the merchant approves the payment manually or by matching a bank-statement CSV.

Works with Expo and bare React Native. The API mirrors `@settleupi/react`.

## Install

```sh
npm i @settleupi/react-native @settleupi/core react-native-svg
```

- **Expo:** `npx expo install react-native-svg`. Works in Expo Go for the UI; UPI apps only open on a real device.
- **Bare RN:** follow the react-native-svg install notes (`cd ios && pod install`).

### Letting the app see UPI apps

`Linking.canOpenURL` can return `false` on a phone that has UPI apps installed unless you declare the scheme. UpiPayButton therefore always tries `openURL` and only shows an error if that fails, but declaring the scheme is still recommended.

**Android 11+** (`android/app/src/main/AndroidManifest.xml`, inside `<manifest>`):

```xml
<queries>
  <intent>
    <action android:name="android.intent.action.VIEW" />
    <data android:scheme="upi" />
  </intent>
</queries>
```

**iOS** (`Info.plist`, or `ios.infoPlist` in `app.json` for Expo):

```xml
<key>LSApplicationQueriesSchemes</key>
<array>
  <string>upi</string><string>tez</string><string>phonepe</string><string>paytmmp</string>
</array>
```

See `examples/expo-checkout` for an Expo config plugin that adds the Android part.

## Quick start

```tsx
import { Clipboard, SafeAreaView } from 'react-native';
import { UpiCheckout } from '@settleupi/react-native';

export default function Pay() {
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <UpiCheckout
        slug="k3j9x0example"
        baseUrl="https://shop.example.com/api/upi"
        copyToClipboard={(text) => Clipboard.setString(text)}
        onStatusChange={(status) => console.log('status', status)}
      />
    </SafeAreaView>
  );
}
```

## Components

### `UpiCheckout`

| Prop              | Type                        | Notes                                        |
| ----------------- | --------------------------- | -------------------------------------------- |
| `slug`            | `string`                    | Payment link slug (from `/pay/<slug>`).      |
| `client`          | `UpiClient`                 | From `createUpiClient` in `@settleupi/core`. |
| `baseUrl`         | `string`                    | Used when no `client` is given.              |
| `onStatusChange`  | `(status, payment) => void` | Fires on load and on every change.           |
| `theme`           | `UpiThemeOverride`          | Partial theme.                               |
| `copyToClipboard` | `(text: string) => void`    | Copy button is hidden without it.            |
| `pollMs`          | `number`                    | Default 5000.                                |

### `UpiQrCode`

`value` (required), `size` (200), `foreground`, `background`, `accessibilityLabel`.

### `UpiPayButton`

`uri` (required), `app` (`'any' | 'gpay' | 'phonepe' | 'paytm'`, default `'any'`), `label`, `onError(message)`.

### `UpiAppPicker`

`uri` (required), `apps` (default all four), `onError`.

### `UtrForm`

`onSubmit(utr, payerName?) => Promise<void>` (required), `disabled`. Strips spaces and dashes, needs 12 digits, shows friendly errors (including a UTR already used).

### `PaymentStatusBadge`

`status: PaymentStatus`.

### `useUpiPayment(slug, { client, pollMs? })`

Returns `{ payment, loading, error, submitUtr, refresh }`. Polls while the payment is `created` or `submitted`, stops at a terminal status, pauses in the background and refreshes on return.

## Theming

```tsx
<UpiThemeProvider theme={{ colors: { primary: '#0d9488' }, radius: { md: 14 } }}>
  <UpiCheckout slug="..." client={client} />
</UpiThemeProvider>
```

The theme has `colors`, `radius` and `fontSizes`. Light and dark defaults (`lightTheme`, `darkTheme`) are picked with `useColorScheme`. Read it with `useUpiTheme()`.

## Accessibility

Buttons and inputs carry roles and labels, errors use the `alert` role, and `UpiCheckout` announces status changes to screen readers. Text follows the system font scale.

## Metro

The `react-native` export points at `src/index.ts`, so Metro compiles the TypeScript directly. Other bundlers use `dist` (ESM and CJS).

MIT licensed.
