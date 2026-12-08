import { SettleUpiError, type PublicPayment, type UpiClient } from '@settleupi/core';

export const URI = 'upi://pay?pa=shop%40okaxis&pn=Shop&am=499.00&cu=INR&tn=Order';

export function makePayment(over: Partial<PublicPayment> = {}): PublicPayment {
  return {
    slug: 'abc',
    reference: 'STL-123',
    amountPaise: 49900,
    currency: 'INR',
    payeeName: 'Test Shop',
    payeeVpa: 'shop@okaxis',
    note: 'Order 7',
    status: 'created',
    expiresAt: null,
    upiUri: URI,
    utrSubmitted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

export function makeClient(initial: PublicPayment = makePayment()) {
  let current = initial;
  const client = {
    getPublicPayment: jest.fn(async () => current),
    submitUtr: jest.fn(async () => {
      current = { ...current, status: 'submitted', utrSubmitted: true };
      return current;
    }),
  } as unknown as UpiClient & {
    getPublicPayment: jest.Mock;
    submitUtr: jest.Mock;
  };
  return { client, set: (p: PublicPayment) => (current = p) };
}

export const utrUsed = () => new SettleUpiError('UTR_ALREADY_USED', 'dup');
