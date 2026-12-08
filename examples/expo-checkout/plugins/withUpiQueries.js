const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Adds <queries><intent> for the `upi` scheme so Android 11+ lets the app see UPI apps.
 * Without it, Linking.canOpenURL('upi://...') returns false even when apps are installed.
 */
module.exports = function withUpiQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const queries = manifest.queries ?? (manifest.queries = [{}]);
    const first = queries[0] ?? (queries[0] = {});
    const intents = first.intent ?? (first.intent = []);
    const exists = intents.some((i) =>
      (i.data ?? []).some((d) => d.$?.['android:scheme'] === 'upi'),
    );
    if (!exists) {
      intents.push({
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        data: [{ $: { 'android:scheme': 'upi' } }],
      });
    }
    return cfg;
  });
};
