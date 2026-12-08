import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isValidUtr, normalizeUtr } from '@settleupi/core';
import { friendlyError } from './messages';
import { useUpiTheme } from './theme';

export interface UtrFormProps {
  onSubmit: (utr: string, payerName?: string) => Promise<void>;
  disabled?: boolean;
}

export function UtrForm({ onSubmit, disabled = false }: UtrFormProps) {
  const theme = useUpiTheme();
  const [utr, setUtr] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const blocked = disabled || submitting;

  const submit = async () => {
    const clean = normalizeUtr(utr);
    if (!isValidUtr(clean)) {
      setError('Enter the 12-digit UTR shown in your UPI app after paying.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(clean, name.trim() || undefined);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const input = {
    borderWidth: 1,
    borderColor: error ? theme.colors.danger : theme.colors.border,
    borderRadius: theme.radius.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.background,
    fontSize: theme.fontSizes.body,
    paddingHorizontal: 12,
    minHeight: 48,
  };

  return (
    <View style={styles.form}>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: '600' }}>
        Already paid? Enter your UTR
      </Text>
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.small }}>
        Find the 12-digit UTR (Google Pay: "UPI transaction ID", Paytm: "UPI Ref No.") on the
        payment success screen or in your bank SMS.
      </Text>
      <TextInput
        accessibilityLabel="UTR, 12 digits"
        value={utr}
        onChangeText={(t) => {
          setUtr(t);
          if (error) setError(null);
        }}
        keyboardType="number-pad"
        placeholder="e.g. 4123 4567 8901"
        placeholderTextColor={theme.colors.textMuted}
        maxLength={20}
        editable={!blocked}
        style={input}
      />
      <TextInput
        accessibilityLabel="Your name (optional)"
        value={name}
        onChangeText={setName}
        placeholder="Your name (optional)"
        placeholderTextColor={theme.colors.textMuted}
        editable={!blocked}
        style={input}
      />
      {error ? (
        <Text
          accessibilityRole="alert"
          style={{ color: theme.colors.danger, fontSize: theme.fontSizes.small }}
        >
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Submit UTR"
        accessibilityState={{ disabled: blocked, busy: submitting }}
        disabled={blocked}
        onPress={submit}
        style={[
          styles.button,
          {
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radius.md,
            opacity: blocked ? 0.5 : 1,
          },
        ]}
      >
        <Text
          style={{
            color: theme.colors.onPrimary,
            fontSize: theme.fontSizes.body,
            fontWeight: '600',
          }}
        >
          {submitting ? 'Submitting...' : 'Submit UTR'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 48 },
});
