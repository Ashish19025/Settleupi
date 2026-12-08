import { useMemo, useState } from 'react';
import { Button, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { StatusBar } from 'expo-status-bar';
import { createUpiClient } from '@settleupi/core';
import { UpiCheckout } from '@settleupi/react-native';

// 10.0.2.2 is the host machine as seen from the Android emulator.
// On a real phone use your computer's LAN IP, e.g. http://192.168.1.20:4000.
const DEFAULT_API = 'http://10.0.2.2:4000';

/** Accepts a bare slug or a full `https://host/pay/<slug>` link. */
export function parseSlug(input: string): string {
  const match = /\/pay\/([^/?#\s]+)/.exec(input);
  return (match?.[1] ?? input).trim();
}

export default function App() {
  const [slugInput, setSlugInput] = useState('');
  const [apiUrl, setApiUrl] = useState(DEFAULT_API);
  const [active, setActive] = useState<{ slug: string; apiUrl: string } | null>(null);
  const client = useMemo(
    () => (active ? createUpiClient({ baseUrl: active.apiUrl }) : null),
    [active],
  );

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="auto" />
      <View style={styles.form}>
        <Text style={styles.label}>Payment link slug or /pay/ URL</Text>
        <TextInput
          style={styles.input}
          value={slugInput}
          onChangeText={setSlugInput}
          autoCapitalize="none"
        />
        <Text style={styles.label}>API base URL</Text>
        <TextInput
          style={styles.input}
          value={apiUrl}
          onChangeText={setApiUrl}
          autoCapitalize="none"
        />
        <Button
          title="Load payment"
          onPress={() => {
            const slug = parseSlug(slugInput);
            if (slug) setActive({ slug, apiUrl: apiUrl.trim() });
          }}
        />
      </View>
      {active && client ? (
        <UpiCheckout
          key={active.slug + active.apiUrl}
          slug={active.slug}
          client={client}
          copyToClipboard={(text) => void Clipboard.setStringAsync(text)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  form: { padding: 16, gap: 6 },
  label: { fontSize: 13, color: '#555' },
  input: { borderWidth: 1, borderColor: '#bbb', borderRadius: 8, padding: 10, marginBottom: 6 },
});
