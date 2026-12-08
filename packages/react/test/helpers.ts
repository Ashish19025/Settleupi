import type { PublicPayment, UpiClient } from '@settleupi/core';

export function makePayment(overrides: Partial<PublicPayment> = {}): PublicPayment {
  return {
    slug: 'abc123',
    reference: 'STL-0001',
    amountPaise: 49950,
    currency: 'INR',
    payeeName: 'Asha Stores',
    payeeVpa: 'asha@okaxis',
    note: 'Order 42',
    status: 'created',
    expiresAt: null,
    upiUri: 'upi://pay?pa=asha%40okaxis&pn=Asha%20Stores&am=499.50&cu=INR&tn=Order%2042',
    utrSubmitted: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

/** A UpiClient whose payer-side methods are vi.fn-style stubs supplied by the test. */
export function fakeClient(partial: Partial<UpiClient>): UpiClient {
  const unused = () => Promise.reject(new Error('not used in this test'));
  return {
    getPublicPayment: unused,
    submitUtr: unused,
    qrSvgUrl: () => '',
    listPayments: unused,
    createPayment: unused,
    getPayment: unused,
    approvePayment: unused,
    rejectPayment: unused,
    cancelPayment: unused,
    reconcile: unused,
    getStats: unused,
    ...partial,
  };
}
