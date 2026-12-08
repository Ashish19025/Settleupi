import { StyleSheet, View } from 'react-native';
import { UpiPayButton, type UpiAppChoice } from './UpiPayButton';

export interface UpiAppPickerProps {
  uri: string;
  /** Which buttons to show, in order. Default: all four. */
  apps?: UpiAppChoice[];
  onError?: (message: string) => void;
}

const DEFAULT_APPS: UpiAppChoice[] = ['gpay', 'phonepe', 'paytm', 'any'];
const LABELS: Record<UpiAppChoice, string> = {
  gpay: 'Google Pay',
  phonepe: 'PhonePe',
  paytm: 'Paytm',
  any: 'Other UPI app',
};

export function UpiAppPicker({ uri, apps = DEFAULT_APPS, onError }: UpiAppPickerProps) {
  return (
    <View style={styles.column} accessibilityRole="menu">
      {apps.map((app) => (
        <UpiPayButton key={app} uri={uri} app={app} label={LABELS[app]} onError={onError} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ column: { gap: 8 } });
