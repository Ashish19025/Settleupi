import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_AMOUNT_PAISE,
  assertAmountPaise,
  formatInr,
  paiseToAmountString,
  toPaise,
  SettleUpiError,
} from '../src';

describe('toPaise', () => {
  it.each([
    ['999', 99900],
    ['999.5', 99950],
    ['999.50', 99950],
    ['0.01', 1],
    ['₹1,234.56', 123456],
    ['INR 10', 1000],
    ['  42  ', 4200],
    [999.99, 99999],
    [0.1 + 0.2 > 0.3 ? 12.34 : 0, 1234],
  ])('reads %p as %p paise', (input, expected) => {
    expect(toPaise(input)).toBe(expected);
  });

  it.each(['', 'abc', '-5', '1.234', '1e3', '1.2.3', '₹'])('rejects %p', (input) => {
    expect(() => toPaise(input)).toThrow(SettleUpiError);
  });

  it('rejects non-finite numbers', () => {
    expect(() => toPaise(Number.NaN)).toThrow(/finite/);
    expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow(/finite/);
  });

  it('rejects absurdly long amounts instead of losing precision', () => {
    expect(() => toPaise('12345678901234')).toThrow(/too large/);
  });
});

describe('assertAmountPaise', () => {
  it('accepts ₹1 to ₹1,00,000 by default', () => {
    expect(() => assertAmountPaise(100)).not.toThrow();
    expect(() => assertAmountPaise(DEFAULT_MAX_AMOUNT_PAISE)).not.toThrow();
  });

  it('rejects below ₹1, above the max, fractions and non-numbers', () => {
    expect(() => assertAmountPaise(99)).toThrow(/between/);
    expect(() => assertAmountPaise(DEFAULT_MAX_AMOUNT_PAISE + 1)).toThrow(/between/);
    expect(() => assertAmountPaise(100.5)).toThrow(/whole number/);
    expect(() => assertAmountPaise('100')).toThrow(/whole number/);
  });

  it('honours custom limits', () => {
    expect(() => assertAmountPaise(50, { min: 1 })).not.toThrow();
    expect(() => assertAmountPaise(5_00_000_00, { max: 5_00_000_00 })).not.toThrow();
  });
});

describe('paiseToAmountString', () => {
  it('always has two decimals', () => {
    expect(paiseToAmountString(99900)).toBe('999.00');
    expect(paiseToAmountString(5)).toBe('0.05');
    expect(paiseToAmountString(123456)).toBe('1234.56');
  });

  it('rejects negatives and fractions', () => {
    expect(() => paiseToAmountString(-1)).toThrow();
    expect(() => paiseToAmountString(1.5)).toThrow();
  });
});

describe('formatInr', () => {
  it('groups digits the Indian way', () => {
    expect(formatInr(123456789)).toBe('₹12,34,567.89');
    expect(formatInr(1_00_000_00)).toBe('₹1,00,000');
    expect(formatInr(99900)).toBe('₹999');
    expect(formatInr(100000)).toBe('₹1,000');
  });

  it('supports always-decimals, no symbol and negatives', () => {
    expect(formatInr(99900, { decimals: 'always' })).toBe('₹999.00');
    expect(formatInr(150, { symbol: false })).toBe('1.50');
    expect(formatInr(-2500)).toBe('-₹25');
  });
});
