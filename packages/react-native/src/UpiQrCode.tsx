import { useMemo } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { qrMatrix, qrPath } from '@settleupi/core';

export interface UpiQrCodeProps {
  /** Usually the payment's `upiUri`. */
  value: string;
  /** Width and height in dp. Default 200. */
  size?: number;
  foreground?: string;
  background?: string;
  accessibilityLabel?: string;
}

const MARGIN = 4;

/** Draws the QR with react-native-svg from core's matrix: no network, no native module. */
export function UpiQrCode({
  value,
  size = 200,
  foreground = '#000000',
  background = '#ffffff',
  accessibilityLabel = 'UPI payment QR code',
}: UpiQrCodeProps) {
  const { d, box } = useMemo(() => {
    const matrix = qrMatrix(value);
    return { d: qrPath(matrix, MARGIN), box: matrix.size + MARGIN * 2 };
  }, [value]);

  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${box} ${box}`}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID="upi-qr"
    >
      <Rect width={box} height={box} fill={background} />
      <Path d={d} fill={foreground} />
    </Svg>
  );
}
