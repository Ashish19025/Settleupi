import { StyleSheet, Text, View } from 'react-native';
import { STATUS_LABELS, type PaymentStatus } from '@settleupi/core';
import { useUpiTheme, type UpiTheme } from './theme';

export interface PaymentStatusBadgeProps {
  status: PaymentStatus;
}

function statusColor(status: PaymentStatus, c: UpiTheme['colors']): string {
  switch (status) {
    case 'approved':
      return c.success;
    case 'rejected':
    case 'expired':
    case 'cancelled':
      return c.danger;
    case 'submitted':
      return c.warning;
    default:
      return c.textMuted;
  }
}

export function PaymentStatusBadge({ status }: PaymentStatusBadgeProps) {
  const theme = useUpiTheme();
  const color = statusColor(status, theme.colors);
  const label = STATUS_LABELS[status];
  return (
    <View
      accessible
      accessibilityLabel={`Payment status: ${label}`}
      style={[styles.badge, { borderColor: color, borderRadius: theme.radius.lg }]}
    >
      <Text style={{ color, fontSize: theme.fontSizes.small, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
});
