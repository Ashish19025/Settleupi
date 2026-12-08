import { SettleUpiError } from './errors';

/**
 * All money in SettleUPI is an integer number of paise (₹1 = 100 paise).
 * Floats never touch an amount: 0.1 + 0.2 bugs are how payment systems lose money.
 */

/** ₹1 — UPI apps refuse anything smaller. */
export const MIN_AMOUNT_PAISE = 100;

/**
 * ₹1,00,000 — the common per-transaction UPI limit for payments to merchants.
 * Some categories allow more; pass your own `max` to `assertAmountPaise` if yours does.
 */
export const DEFAULT_MAX_AMOUNT_PAISE = 1_00_000_00;

const RUPEE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Converts a rupee amount typed by a person ("999", "999.5", "₹1,234.50", 999.5) to paise.
 * Rejects negatives, more than two decimals, empty input and anything non-numeric.
 */
export function toPaise(value: string | number): number {
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new SettleUpiError('VALIDATION_ERROR', 'Amount must be a finite number.');
    }
    // String(999.99) is "999.99"; String(1e21) is "1e+21", which the pattern rejects.
    text = String(value);
  } else if (typeof value === 'string') {
    text = value;
  } else {
    throw new SettleUpiError('VALIDATION_ERROR', 'Amount must be a string or a number.');
  }

  const cleaned = text
    .trim()
    .replace(/^₹\s*/, '')
    .replace(/^INR\s*/i, '')
    .replace(/[,\s]/g, '');
  const match = RUPEE_PATTERN.exec(cleaned);
  if (!match) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      `"${text}" is not a valid amount. Use rupees with at most two decimals, e.g. 999 or 999.50.`,
    );
  }
  const rupees = match[1] ?? '0';
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (rupees.length > 13) {
    throw new SettleUpiError('VALIDATION_ERROR', 'Amount is too large.');
  }
  return Number(rupees) * 100 + Number(fraction);
}

export interface AmountLimits {
  min?: number;
  max?: number;
}

/** Throws unless `paise` is a whole number inside [min, max] (defaults ₹1 – ₹1,00,000). */
export function assertAmountPaise(
  paise: unknown,
  limits: AmountLimits = {},
): asserts paise is number {
  const min = limits.min ?? MIN_AMOUNT_PAISE;
  const max = limits.max ?? DEFAULT_MAX_AMOUNT_PAISE;
  if (typeof paise !== 'number' || !Number.isSafeInteger(paise)) {
    throw new SettleUpiError('VALIDATION_ERROR', 'Amount must be a whole number of paise.');
  }
  if (paise < min || paise > max) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      `Amount must be between ${formatInr(min)} and ${formatInr(max)}.`,
      { min, max, received: paise },
    );
  }
}

/** "999.00" — the exact format the `am` field of a UPI link expects. */
export function paiseToAmountString(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      'Amount must be a non-negative whole number of paise.',
    );
  }
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** Groups digits the Indian way: 1234567 → "12,34,567". */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const head = digits.slice(0, -3);
  return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

export interface FormatInrOptions {
  /** 'auto' hides ".00" on whole rupees (default); 'always' keeps two decimals. */
  decimals?: 'auto' | 'always';
  /** Prefix with ₹ (default true). */
  symbol?: boolean;
}

/**
 * Formats paise as Indian rupees: 123456 → "₹1,234.56", 99900 → "₹999".
 * Hand-written instead of `Intl.NumberFormat` so it behaves the same on every
 * JavaScript engine, including React Native's Hermes.
 */
export function formatInr(paise: number, options: FormatInrOptions = {}): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = groupIndian(String(Math.floor(abs / 100)));
  const rest = abs % 100;
  const showDecimals = options.decimals === 'always' || rest !== 0;
  const body = showDecimals ? `${rupees}.${String(rest).padStart(2, '0')}` : rupees;
  const symbol = options.symbol === false ? '' : '₹';
  return `${negative ? '-' : ''}${symbol}${body}`;
}
