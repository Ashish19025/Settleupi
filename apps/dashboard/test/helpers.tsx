import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import type { Payment, PaymentWithEvents, Stats } from '@settleupi/core';
import { App } from '../src/App';
import { storeSession } from '../src/api';
import { AuthProvider } from '../src/auth';
import { ToastProvider } from '../src/toast';

export interface FakeRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Record<string, string>;
}
export type Handler = (req: FakeRequest) => { status?: number; body?: unknown } | undefined;

/** Replaces global fetch. Handlers are tried in order; unmatched requests return 404. */
export function mockApi(handlers: Record<string, Handler>) {
  const calls: FakeRequest[] = [];
  const fn = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const req: FakeRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/api/, ''),
      query: url.searchParams,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(req);
    for (const [key, handler] of Object.entries(handlers)) {
      const [method, pattern] = key.split(' ') as [string, string];
      if (method !== req.method || !new RegExp(`^${pattern}$`).test(req.path)) continue;
      const out = handler(req);
      if (!out) continue;
      return new Response(JSON.stringify(out.body ?? {}), {
        status: out.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'No route' } }), {
      status: 404,
    });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

export function signIn() {
  storeSession({ token: 'test-token', expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
}

export function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

export function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'pay_1',
    slug: 'slug1',
    reference: 'STL-0001',
    amountPaise: 49950,
    currency: 'INR',
    payeeVpa: 'asha@okaxis',
    payeeName: 'Asha Stores',
    note: 'Order 42',
    customerName: 'Ravi Kumar',
    customerContact: null,
    status: 'submitted',
    utr: '412345678901',
    payerName: 'Ravi',
    rejectReason: null,
    submittedAt: '2026-12-08T09:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    expiresAt: null,
    createdAt: '2026-12-08T08:00:00.000Z',
    updatedAt: '2026-12-08T09:00:00.000Z',
    metadata: {},
    ...overrides,
  };
}

export function withEvents(p: Payment): PaymentWithEvents {
  return {
    ...p,
    events: [
      {
        id: 'e1',
        paymentId: p.id,
        type: 'created',
        actor: 'admin',
        data: {},
        createdAt: p.createdAt,
      },
      {
        id: 'e2',
        paymentId: p.id,
        type: 'utr_submitted',
        actor: 'payer',
        data: {},
        createdAt: p.createdAt,
      },
    ],
  };
}

export const STATS: Stats = {
  counts: { created: 2, submitted: 1, approved: 5, rejected: 0, cancelled: 0, expired: 1 },
  approvedPaise: 1_250_000,
  pendingVerificationPaise: 49950,
  last7Days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-12-0${i + 2}`,
    paise: i === 6 ? 99900 : i * 10000,
  })),
};
