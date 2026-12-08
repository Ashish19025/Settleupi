# SettleUPI Expo checkout example

A tiny Expo app that renders `UpiCheckout` from `@settleupi/react-native` for a payment link created on your SettleUPI server.

## Run

1. Start the SettleUPI API (see the repo root README) and create a payment link; copy its slug or `/pay/<slug>` URL.
2. From this folder:

   ```sh
   npm install
   npx expo start
   ```

3. Open on a device with Expo Dev Client / a development build (see below), paste the slug, set the API base URL, tap **Load payment**.

API URL: `http://10.0.2.2:4000` reaches your computer from the Android emulator. On a real phone use your computer's LAN IP (e.g. `http://192.168.1.20:4000`) on the same Wi-Fi.

## Important notes

- **UPI apps only open on a real device.** Emulators have no GPay/PhonePe, so the buttons show a friendly "no UPI app" message there. The QR and UTR form still work.
- This folder is intentionally **not** an npm workspace. `@settleupi/*` come from `file:` links to `../../packages`; `metro.config.js` watches those folders so local source is used. Build core first (`npm run build -w @settleupi/core` at the repo root) if your tooling needs `dist`.
- **Android 11+** package visibility is handled by `plugins/withUpiQueries.js` (adds `<queries>` for the `upi` scheme). It needs a native build: `npx expo prebuild` or `npx expo run:android`. It does not apply in Expo Go.
- **iOS** `LSApplicationQueriesSchemes` is set via `ios.infoPlist` in `app.json`.
- `expo-clipboard` is only this example's choice for the copy button; the library takes a plain `copyToClipboard` callback.
- Versions are pinned for Expo SDK 54; run `npx expo install --fix` if you use another SDK.
