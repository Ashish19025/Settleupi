import { describe, expect, it } from 'vitest';
import {
  assertUtr,
  assertVpa,
  extractUtrCandidates,
  generateReference,
  generateSlug,
  isValidReference,
  isValidSlug,
  isValidUtr,
  isValidVpa,
  normalizeUtr,
} from '../src';

describe('VPA', () => {
  it.each(['shop@okaxis', 'my.shop-1@ybl', 'A_B@paytm', '9876543210@upi', '  Shop@OKHDFCBANK '])(
    'accepts %p',
    (vpa) => expect(isValidVpa(vpa)).toBe(true),
  );

  it.each([
    '',
    'shop',
    '@okaxis',
    'shop@',
    'shop@@okaxis',
    'sh op@okaxis',
    'shop@1bank',
    'a@b',
    42,
  ])('rejects %p', (vpa) => expect(isValidVpa(vpa)).toBe(false));

  it('normalises to lowercase without spaces', () => {
    expect(assertVpa('  Shop@OKAxis ')).toBe('shop@okaxis');
  });
});

describe('UTR', () => {
  it('accepts 12 digits, with pasted spaces or dashes', () => {
    expect(isValidUtr('412345678901')).toBe(true);
    expect(isValidUtr('4123 4567 8901')).toBe(true);
    expect(assertUtr('4123-4567-8901')).toBe('412345678901');
    expect(normalizeUtr(' 41 23 ')).toBe('4123');
  });

  it.each(['41234567890', '4123456789012', 'abcdefghijkl', '000000000000', '999999999999', null])(
    'rejects %p',
    (utr) => expect(isValidUtr(utr)).toBe(false),
  );

  it('finds stand-alone 12-digit numbers in narrations', () => {
    expect(extractUtrCandidates('UPI/412345678901/Payment from Asha/okaxis')).toEqual([
      '412345678901',
    ]);
    expect(extractUtrCandidates('UPI-512345678901-ASHA UPI-612345678901-RAVI')).toEqual([
      '512345678901',
      '612345678901',
    ]);
  });

  it('ignores longer digit runs such as account numbers', () => {
    expect(extractUtrCandidates('A/C 50100123456789 NEFT')).toEqual([]);
    expect(extractUtrCandidates('412345678901234')).toEqual([]);
  });

  it('finds back-to-back UTRs separated by one character', () => {
    expect(extractUtrCandidates('412345678901/512345678901')).toEqual([
      '412345678901',
      '512345678901',
    ]);
  });
});

describe('references and slugs', () => {
  it('generates prefixed Crockford references', () => {
    const ref = generateReference();
    expect(ref).toMatch(/^STL[0-9A-HJKMNP-TV-Z]{9}$/);
    expect(isValidReference(ref)).toBe(true);
    expect(generateReference('INV', 6)).toMatch(/^INV[0-9A-Z]{6}$/);
  });

  it('rejects unsafe prefixes', () => {
    expect(() => generateReference('bad-prefix')).toThrow();
  });

  it('generates unguessable lowercase slugs', () => {
    const slugs = new Set(Array.from({ length: 500 }, () => generateSlug()));
    expect(slugs.size).toBe(500);
    for (const slug of slugs) expect(isValidSlug(slug)).toBe(true);
  });

  it('rejects slugs with characters outside the alphabet', () => {
    expect(isValidSlug('abc')).toBe(false);
    expect(isValidSlug('../../etc/passwd')).toBe(false);
    expect(isValidSlug('ilouilouilou')).toBe(false);
  });
});
