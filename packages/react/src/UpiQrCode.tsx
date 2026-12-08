import { useMemo } from 'react';
import { qrMatrix, qrPath } from '@settleupi/core';

export interface UpiQrCodeProps {
  /** Usually a `upi://pay?...` link. */
  value: string;
  /** Rendered width and height in CSS pixels. Default 220. */
  size?: number;
  /** Accessible label. Default "UPI payment QR code". */
  title?: string;
  foreground?: string;
  background?: string;
  className?: string;
}

/**
 * Inline SVG QR code, computed locally (no network, no canvas). Renders identically
 * on the server and in the browser, so it is safe for SSR.
 */
export function UpiQrCode({
  value,
  size = 220,
  title = 'UPI payment QR code',
  foreground = '#000000',
  background = '#ffffff',
  className,
}: UpiQrCodeProps) {
  const { box, path } = useMemo(() => {
    const matrix = qrMatrix(value);
    return { box: matrix.size + 8, path: qrPath(matrix, 4) };
  }, [value]);

  return (
    <svg
      className={`stl-qr${className ? ` ${className}` : ''}`}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={`0 0 ${box} ${box}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      <rect width={box} height={box} fill={background} />
      <path d={path} fill={foreground} />
    </svg>
  );
}
