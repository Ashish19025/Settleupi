import QRCode from 'qrcode';
import { SettleUpiError } from './errors';

/**
 * QR codes for UPI links. The matrix is computed once here so every renderer — the SVG
 * string below, the React component and the React Native component — draws the exact
 * same code from the same data, with no canvas and no native module.
 */

export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  /** Modules per side, without the quiet zone. */
  size: number;
  /** `true` = dark module. Row-major: `cells[row][col]`. */
  cells: boolean[][];
}

export function qrMatrix(text: string, errorCorrectionLevel: QrErrorLevel = 'M'): QrMatrix {
  if (!text) throw new SettleUpiError('VALIDATION_ERROR', 'Nothing to encode in the QR code.');
  const qr = QRCode.create(text, { errorCorrectionLevel });
  const size = qr.modules.size;
  const cells: boolean[][] = [];
  for (let row = 0; row < size; row += 1) {
    const line: boolean[] = [];
    for (let col = 0; col < size; col += 1) line.push(Boolean(qr.modules.get(row, col)));
    cells.push(line);
  }
  return { size, cells };
}

/**
 * One SVG path for all dark modules. Adjacent modules on a row are merged into a single
 * rectangle, which keeps the path short (a typical UPI QR is ~2–4 KB of SVG).
 * Coordinates include `margin` modules of quiet zone on every side.
 */
export function qrPath(matrix: QrMatrix, margin = 4): string {
  let d = '';
  matrix.cells.forEach((line, row) => {
    let col = 0;
    while (col < line.length) {
      if (!line[col]) {
        col += 1;
        continue;
      }
      const start = col;
      while (col < line.length && line[col]) col += 1;
      d += `M${start + margin} ${row + margin}h${col - start}v1h-${col - start}z`;
    }
  });
  return d;
}

export interface QrSvgOptions {
  /** Rendered width/height in pixels (the viewBox scales). Default 256. */
  size?: number;
  /** Quiet zone in modules. UPI scanners want at least 2; 4 is the standard. */
  margin?: number;
  foreground?: string;
  background?: string;
  errorCorrectionLevel?: QrErrorLevel;
  /** Accessible label read by screen readers. */
  title?: string;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Complete standalone `<svg>` string — serve it as `image/svg+xml` or inline it. */
export function qrSvg(text: string, options: QrSvgOptions = {}): string {
  const margin = options.margin ?? 4;
  const matrix = qrMatrix(text, options.errorCorrectionLevel ?? 'M');
  const box = matrix.size + margin * 2;
  const px = options.size ?? 256;
  const fg = escapeXml(options.foreground ?? '#000000');
  const bg = escapeXml(options.background ?? '#ffffff');
  const title = escapeXml(options.title ?? 'UPI payment QR code');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${box} ${box}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="${title}">` +
    `<title>${title}</title>` +
    `<rect width="${box}" height="${box}" fill="${bg}"/>` +
    `<path fill="${fg}" d="${qrPath(matrix, margin)}"/>` +
    `</svg>`
  );
}
