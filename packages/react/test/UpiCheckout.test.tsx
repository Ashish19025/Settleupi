import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UpiCheckout } from '../src';
import { makePayment } from './helpers';

/** A tiny in-memory server behind a fake fetch. */
function fakeServer(initial = makePayment()) {
  let payment = initial;
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url.endsWith('/public/payments/missing')) {
      return json(404, { error: { code: 'NOT_FOUND', message: 'No such payment' } });
    }
    if (method === 'POST' && url.endsWith('/utr')) {
      const { utr } = JSON.parse(String(init?.body)) as { utr: string };
      if (utr === '999999999991') {
        return json(409, { error: { code: 'UTR_ALREADY_USED', message: 'used' } });
      }
      payment = { ...payment, status: 'submitted', utrSubmitted: true };
      return json(200, payment);
    }
    return json(200, payment);
  });
  return { fetchFn, calls, set: (p: typeof payment) => (payment = p) };
}

function renderCheckout(server: ReturnType<typeof fakeServer>, extra = {}) {
  // baseUrl path creates its own client from the global fetch.
  vi.stubGlobal('fetch', server.fetchFn);
  return render(<UpiCheckout slug="abc123" baseUrl="/api" pollMs={60_000} {...extra} />);
}

describe('UpiCheckout', () => {
  it('shows payee, amount, reference, QR, pay buttons and the UTR form', async () => {
    renderCheckout(fakeServer());
    expect(await screen.findByText('Asha Stores')).toBeTruthy();
    expect(screen.getByText('₹499.50')).toBeTruthy();
    expect(screen.getByText(/Order 42/)).toBeTruthy();
    expect(screen.getByText(/UPK-0001/)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'UPI payment QR code' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pay with UPI app' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'PhonePe' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy UPI ID' })).toBeTruthy();
    expect(screen.getByLabelText(/UTR \/ UPI Ref No/)).toBeTruthy();
  });

  it('submits a UTR and then shows the received message', async () => {
    const server = fakeServer();
    const onStatusChange = vi.fn();
    renderCheckout(server, { onStatusChange });
    await screen.findByText('Asha Stores');
    fireEvent.change(screen.getByLabelText(/UTR \/ UPI Ref No/), {
      target: { value: '4123 4567 8901' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    expect(await screen.findByText("We've received your UTR")).toBeTruthy();
    expect(screen.getByText(/merchant will confirm shortly/)).toBeTruthy();
    expect(screen.queryByLabelText(/UTR \/ UPI Ref No/)).toBeNull();
    const post = server.calls.find((c) => c.method === 'POST');
    expect(post?.url).toBe('/api/public/payments/abc123/utr');
    expect(post?.body).toMatchObject({ utr: '412345678901' });
    expect(onStatusChange.mock.calls.map((c) => c[0])).toEqual(['created', 'submitted']);
  });

  it('shows a friendly error when the UTR was already used', async () => {
    renderCheckout(fakeServer());
    await screen.findByText('Asha Stores');
    fireEvent.change(screen.getByLabelText(/UTR \/ UPI Ref No/), {
      target: { value: '999999999991' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit UTR' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already been used/);
  });

  it('renders the approved state without the form', async () => {
    renderCheckout(fakeServer(makePayment({ status: 'approved', utrSubmitted: true })));
    expect(await screen.findByText('Payment received')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit UTR' })).toBeNull();
  });

  it.each([
    ['rejected', 'Payment not accepted'],
    ['cancelled', 'This payment was cancelled'],
    ['expired', 'This payment link has expired'],
  ] as const)('renders the %s state', async (status, title) => {
    renderCheckout(fakeServer(makePayment({ status })));
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'UPI payment QR code' })).toBeNull();
  });

  it('treats a created payment past its expiry as expired', async () => {
    renderCheckout(fakeServer(makePayment({ expiresAt: '2020-01-01T00:00:00.000Z' })));
    expect(await screen.findByText('This payment link has expired')).toBeTruthy();
  });

  it('explains an unknown link', async () => {
    vi.stubGlobal('fetch', fakeServer().fetchFn);
    render(<UpiCheckout slug="missing" baseUrl="/api" />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/isn't valid/));
  });

  it('offers a retry on network errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    render(<UpiCheckout slug="abc123" baseUrl="/api" />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
