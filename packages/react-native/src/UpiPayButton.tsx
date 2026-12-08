import { useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text } from 'react-native';
import { UPI_APPS, buildAppUri } from '@settleupi/core';
import { useUpiTheme } from './theme';

export type UpiAppChoice = 'any' | 'gpay' | 'phonepe' | 'paytm';

export interface UpiPayButtonProps {
  /** The `upi://pay?...` link, usually `payment.upiUri`. */
  uri: string;
  /** Open one specific app, or let the system choose ('any', default). */
  app?: UpiAppChoice;
  label?: string;
  /** Called with a friendly message when no UPI app could be opened. */
  onError?: (message: string) => void;
}

export const NO_UPI_APP_MESSAGE =
  'No UPI app could be opened. Install one (Google Pay, PhonePe, Paytm...) or scan the QR code from another phone.';

/**
 * Opens a UPI app. `Linking.canOpenURL` is only a hint: on Android 11+ it returns false
 * for schemes not declared in `<queries>`, and on iOS for schemes missing from
 * `LSApplicationQueriesSchemes`, even when the app is installed. So a `false` is NOT
 * treated as failure: we still try `openURL` and only report an error if it rejects.
 */
export async function openUpiApp(uri: string, app: UpiAppChoice = 'any'): Promise<boolean> {
  const target = app === 'any' ? uri : buildAppUri(app, uri);
  try {
    await Linking.canOpenURL(target);
    await Linking.openURL(target);
    return true;
  } catch {
    return false;
  }
}

export function UpiPayButton({ uri, app = 'any', label, onError }: UpiPayButtonProps) {
  const theme = useUpiTheme();
  const [message, setMessage] = useState<string | null>(null);
  const appName = UPI_APPS.find((a) => a.id === app)?.name;
  const text = label ?? (appName ? `Pay with ${appName}` : 'Pay with UPI app');

  const onPress = useCallback(async () => {
    setMessage(null);
    const ok = await openUpiApp(uri, app);
    if (!ok) {
      setMessage(NO_UPI_APP_MESSAGE);
      onError?.(NO_UPI_APP_MESSAGE);
    }
  }, [uri, app, onError]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radius.md,
            opacity: pressed ? 0.8 : 1,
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
          {text}
        </Text>
      </Pressable>
      {message ? (
        <Text
          accessibilityRole="alert"
          style={{ color: theme.colors.danger, fontSize: theme.fontSizes.small }}
        >
          {message}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 16 },
});
