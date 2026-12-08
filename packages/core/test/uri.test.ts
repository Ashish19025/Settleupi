import { describe, expect, it } from 'vitest';
import { buildAppUri, buildUpiUri, parseUpiUri, sanitizeUpiText } from '../src';

describe('buildUpiUri', () => {
  it('builds the minimal pa/pn/am/cu/tn link', () => {
    const uri = buildUpiUri({
      payeeVpa: 'Shop@OKAxis',
      payeeName: 'Asha Stores',
      amountPaise: 49900,
      note: 'UPK7F3K2Q9MA',
    });
    expect(uri).toBe(
      'upi://pay?pa=shop%40okaxis&pn=Asha%20Stores&am=499.00&cu=INR&tn=UPK7F3K2Q9MA',
    );
  });

  it('leaves out am when no amount is given', () => {
    const uri = buildUpiUri({ payeeVpa: 'shop@okaxis', payeeName: 'Asha' });
    expect(uri).not.toContain('am=');
    expect(uri).toContain('cu=INR');
  });

  it('never sends tr or mc for a personal UPI ID', () => {
    const uri = buildUpiUri({
      payeeVpa: 'shop@okaxis',
      payeeName: 'Asha',
      amountPaise: 100,
      reference: 'UPKABC',
    });
    expect(uri).not.toContain('tr=');
    expect(uri).not.toContain('mc=');
  });

  it('adds mc and tr for a merchant category code', () => {
    const uri = buildUpiUri({
      payeeVpa: 'shop@okaxis',
      payeeName: 'Asha',
      amountPaise: 100,
      reference: 'UPKABC',
      merchantCode: '5411',
    });
    expect(uri).toContain('mc=5411');
    expect(uri).toContain('tr=UPKABC');
  });

  it('strips emoji and symbols that make apps decline', () => {
    expect(sanitizeUpiText('Asha 🛒 Stores™ <b>', 50)).toBe('Asha StoresTM b'); // NFKD turns ™ into TM, which UPI apps accept
    const uri = buildUpiUri({ payeeVpa: 'a1@ybl', payeeName: 'Café ✨', note: 'Order #12 🎉' });
    expect(parseUpiUri(uri).payeeName).toBe('Cafe');
    expect(parseUpiUri(uri).note).toBe('Order #12');
  });

  it('rejects bad input', () => {
    expect(() => buildUpiUri({ payeeVpa: 'nope', payeeName: 'A' })).toThrow(/UPI ID/);
    expect(() => buildUpiUri({ payeeVpa: 'a1@ybl', payeeName: '🛒' })).toThrow(/name/);
    expect(() => buildUpiUri({ payeeVpa: 'a1@ybl', payeeName: 'A', amountPaise: 50 })).toThrow();
    expect(() => buildUpiUri({ payeeVpa: 'a1@ybl', payeeName: 'A', merchantCode: '54' })).toThrow(
      /4 digits/,
    );
  });

  it('caps note and name length', () => {
    const uri = buildUpiUri({
      payeeVpa: 'a1@ybl',
      payeeName: 'N'.repeat(80),
      note: 'x'.repeat(200),
    });
    const parsed = parseUpiUri(uri);
    expect(parsed.payeeName).toHaveLength(50);
    expect(parsed.note).toHaveLength(80);
  });
});

describe('parseUpiUri', () => {
  it('round-trips a built link', () => {
    const uri = buildUpiUri({
      payeeVpa: 'shop@okaxis',
      payeeName: 'Asha',
      amountPaise: 123456,
      note: 'Hi',
    });
    expect(parseUpiUri(uri)).toEqual({
      payeeVpa: 'shop@okaxis',
      payeeName: 'Asha',
      amountPaise: 123456,
      currency: 'INR',
      note: 'Hi',
      reference: null,
      merchantCode: null,
    });
  });

  it('accepts + as space and upper-case keys', () => {
    expect(parseUpiUri('upi://pay?PA=a1@ybl&PN=Asha+Stores').payeeName).toBe('Asha Stores');
  });

  it('rejects non-UPI links and missing payee', () => {
    expect(() => parseUpiUri('https://example.com')).toThrow();
    expect(() => parseUpiUri('upi://pay?pn=Asha')).toThrow(/payee/);
    expect(() => parseUpiUri('upi://pay?pa=%E0%A4')).toThrow(/encoding/);
  });
});

describe('buildAppUri', () => {
  const uri = buildUpiUri({ payeeVpa: 'shop@okaxis', payeeName: 'Asha', amountPaise: 100 });

  it('swaps the scheme for a specific app', () => {
    expect(buildAppUri('phonepe', uri)).toBe(uri.replace('upi://pay', 'phonepe://pay'));
    expect(buildAppUri('gpay', uri).startsWith('tez://upi/pay?pa=')).toBe(true);
  });

  it('rejects unknown apps and non-UPI input', () => {
    expect(() => buildAppUri('bhim' as never, uri)).toThrow(/Unknown/);
    expect(() => buildAppUri('paytm', 'https://x.y?z')).toThrow();
  });
});
