import { useEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  STATUS_LABELS,
  createUpiClient,
  effectiveStatus,
  formatInr,
  type PaymentStatus,
  type PublicPayment,
  type UpiClient,
} from '@settleupi/core';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { UpiAppPicker } from './UpiAppPicker';
import { UpiQrCode } from './UpiQrCode';
import { UtrForm } from './UtrForm';
import { friendlyError } from './messages';
import { UpiThemeProvider, useUpiTheme, type UpiThemeOverride } from './theme';
import { useUpiPayment } from './useUpiPayment';

export interface UpiCheckoutProps {
  slug: string;
  /** Pass either a ready client or a baseUrl (a client is created for you). */
  client?: UpiClient;
  baseUrl?: string;
  onStatusChange?: (status: PaymentStatus, payment: PublicPayment) => void;
  theme?: UpiThemeOverride;
  /** Provide e.g. `Clipboard.setStringAsync`; the copy button is hidden without it. */
  copyToClipboard?: (text: string) => void;
  pollMs?: number;
}

const ANNOUNCE: Partial<Record<PaymentStatus, string>> = {
  submitted: 'UTR submitted. Waiting for the merchant to verify.',
  approved: 'Payment confirmed.',
  rejected: 'Payment was rejected.',
  expired: 'Payment link expired.',
  cancelled: 'Payment was cancelled.',
};

function Body(props: UpiCheckoutProps & { client: UpiClient }) {
  const { slug, client, onStatusChange, copyToClipboard, pollMs } = props;
  const theme = useUpiTheme();
  const { payment, loading, error, submitUtr } = useUpiPayment(slug, { client, pollMs });
  const status = payment ? effectiveStatus(payment) : null;
  const last = useRef<PaymentStatus | null>(null);

  useEffect(() => {
    if (!payment || !status || last.current === status) return;
    const first = last.current === null;
    last.current = status;
    if (!first) {
      const text = ANNOUNCE[status];
      if (text) AccessibilityInfo.announceForAccessibility(text);
    }
    onStatusChange?.(status, payment);
  }, [payment, status, onStatusChange]);

  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.small };

  if (loading && !payment) {
    return <ActivityIndicator accessibilityLabel="Loading payment" color={theme.colors.primary} />;
  }
  if (!payment || !status) {
    return (
      <Text
        accessibilityRole="alert"
        style={{ color: theme.colors.danger, fontSize: theme.fontSizes.body }}
      >
        {friendlyError(error)}
      </Text>
    );
  }

  const unpaid = status === 'created';
  return (
    <View style={styles.stack}>
      <Text style={muted}>Pay to</Text>
      <Text style={[text, { fontSize: theme.fontSizes.title, fontWeight: '700' }]}>
        {payment.payeeName}
      </Text>
      <Text
        accessibilityLabel={`Amount ${formatInr(payment.amountPaise)}`}
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.amount, fontWeight: '800' }}
      >
        {formatInr(payment.amountPaise)}
      </Text>
      <Text style={muted}>
        Ref {payment.reference}
        {payment.note ? ` - ${payment.note}` : ''}
      </Text>
      <PaymentStatusBadge status={status} />

      {status === 'approved' ? (
        <Text style={[text, { color: theme.colors.success, fontWeight: '600' }]}>
          Thank you. Your payment has been confirmed.
        </Text>
      ) : null}
      {status === 'submitted' ? (
        <Text style={text}>
          We have your UTR. The merchant will confirm once the money arrives.
        </Text>
      ) : null}
      {status === 'expired' || status === 'cancelled' ? (
        <Text style={text}>
          This link is no longer valid. Please ask the merchant for a new one.
        </Text>
      ) : null}
      {status === 'rejected' ? (
        <Text style={text}>
          The merchant could not match this payment. Contact them with reference {payment.reference}
          .
        </Text>
      ) : null}

      {unpaid ? (
        <>
          <UpiAppPicker uri={payment.upiUri} />
          <View style={styles.center}>
            <Text style={muted}>Or scan from another phone</Text>
            <UpiQrCode value={payment.upiUri} size={200} />
          </View>
          <View style={styles.copyRow}>
            <Text selectable style={text}>
              {payment.payeeVpa}
            </Text>
            {copyToClipboard ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy UPI ID"
                onPress={() => copyToClipboard(payment.payeeVpa)}
              >
                <Text
                  style={{
                    color: theme.colors.primary,
                    fontSize: theme.fontSizes.body,
                    fontWeight: '600',
                  }}
                >
                  Copy
                </Text>
              </Pressable>
            ) : null}
          </View>
          <UtrForm onSubmit={submitUtr} />
        </>
      ) : null}
      {status === 'submitted' ? <Text style={muted}>Status: {STATUS_LABELS[status]}</Text> : null}
    </View>
  );
}

/** Full payer screen: details, UPI apps, QR, copyable UPI ID, UTR form and result states. */
export function UpiCheckout(props: UpiCheckoutProps) {
  const { client: given, baseUrl, theme } = props;
  const client = useMemo(() => {
    if (given) return given;
    if (!baseUrl) throw new Error('UpiCheckout needs either `client` or `baseUrl`.');
    return createUpiClient({ baseUrl });
  }, [given, baseUrl]);

  return (
    <UpiThemeProvider theme={theme}>
      <Themed>
        <Body {...props} client={client} />
      </Themed>
    </UpiThemeProvider>
  );
}

function Themed({ children }: { children: React.ReactNode }) {
  const theme = useUpiTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  stack: { gap: 12 },
  center: { alignItems: 'center', gap: 8 },
  copyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
