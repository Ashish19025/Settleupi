import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { makePayment, mockApi, renderApp, signIn, withEvents } from './helpers';

describe('payments page', () => {
  it('lists payments, filters by status tab and loads more', async () => {
    signIn();
    const submitted = makePayment();
    const created = makePayment({
      id: 'pay_2',
      reference: 'STL-0002',
      status: 'created',
      utr: null,
      customerName: 'Meena',
    });
    const api = mockApi({
      'GET /payments': (req) => {
        const status = req.query.get('status');
        if (status === 'submitted') return { body: { items: [submitted], nextCursor: null } };
        if (req.query.get('cursor') === 'c1') {
          return {
            body: {
              items: [makePayment({ id: 'pay_3', reference: 'STL-0003' })],
              nextCursor: null,
            },
          };
        }
        return { body: { items: [submitted, created], nextCursor: 'c1' } };
      },
    });
    renderApp('/payments');
    expect(await screen.findByRole('button', { name: 'STL-0001' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeTruthy();
    expect(screen.getByText('Meena')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('button', { name: 'STL-0003' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Payment to verify' }));
    await waitFor(() => expect(screen.queryByText('Meena')).toBeNull());
    expect(
      screen.getByRole('tab', { name: 'Payment to verify' }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(api.calls.some((c) => c.query.get('status') === 'submitted')).toBe(true);
  });

  it('searches with a debounce', async () => {
    signIn();
    const api = mockApi({
      'GET /payments': () => ({ body: { items: [makePayment()], nextCursor: null } }),
    });
    renderApp('/payments');
    await screen.findByRole('button', { name: 'STL-0001' });
    fireEvent.change(screen.getByLabelText('Search payments'), { target: { value: '4123' } });
    await waitFor(() => expect(api.calls.some((c) => c.query.get('q') === '4123')).toBe(true));
  });

  it('shows an empty state', async () => {
    signIn();
    mockApi({ 'GET /payments': () => ({ body: { items: [], nextCursor: null } }) });
    renderApp('/payments');
    expect(await screen.findByText('No payments yet')).toBeTruthy();
  });

  it('opens the drawer and approves after confirming', async () => {
    signIn();
    let payment = makePayment();
    const api = mockApi({
      'GET /payments': () => ({ body: { items: [payment], nextCursor: null } }),
      'GET /payments/pay_1': () => ({ body: withEvents(payment) }),
      'POST /payments/pay_1/approve': () => {
        payment = {
          ...payment,
          status: 'approved',
          decidedAt: '2026-12-08T10:00:00.000Z',
          decidedBy: 'admin',
        };
        return { body: payment };
      },
    });
    renderApp('/payments');
    fireEvent.click(await screen.findByRole('button', { name: 'STL-0001' }));

    const drawer = await screen.findByRole('dialog', { name: 'Payment STL-0001' });
    expect(await within(drawer).findByText('412345678901')).toBeTruthy();
    expect(within(drawer).getByText('Customer submitted a UTR')).toBeTruthy();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Approve' }));
    const confirm = await screen.findByRole('dialog', { name: 'Approve this payment?' });
    expect(api.calls.some((c) => c.path.endsWith('/approve'))).toBe(false);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(api.calls.some((c) => c.path === '/payments/pay_1/approve')).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Approve this payment?' })).toBeNull(),
    );
    expect((await screen.findAllByText('Payment approved')).length).toBeGreaterThan(0);
    // Row badge updated.
    await waitFor(() => expect(within(screen.getByRole('table')).getByText('Paid')).toBeTruthy());
  });

  it('requires a reason to reject and sends it', async () => {
    signIn();
    const payment = makePayment();
    const api = mockApi({
      'GET /payments': () => ({ body: { items: [payment], nextCursor: null } }),
      'GET /payments/pay_1': () => ({ body: withEvents(payment) }),
      'POST /payments/pay_1/reject': (req) => ({
        body: {
          ...payment,
          status: 'rejected',
          rejectReason: (req.body as { reason: string }).reason,
        },
      }),
    });
    renderApp('/payments');
    fireEvent.click(await screen.findByRole('button', { name: 'STL-0001' }));
    const drawer = await screen.findByRole('dialog', { name: 'Payment STL-0001' });
    fireEvent.click(await within(drawer).findByRole('button', { name: 'Reject' }));

    const dialog = await screen.findByRole('dialog', { name: 'Reject this payment' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject payment' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Tell the customer why/);
    expect(api.calls.some((c) => c.path.endsWith('/reject'))).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Not received' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject payment' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.path.endsWith('/reject'))?.body).toEqual({
        reason: 'Not received',
      }),
    );
  });

  it('closes a dialog with Escape without closing the drawer under it', async () => {
    signIn();
    const payment = makePayment();
    mockApi({
      'GET /payments': () => ({ body: { items: [payment], nextCursor: null } }),
      'GET /payments/pay_1': () => ({ body: withEvents(payment) }),
    });
    renderApp('/payments');
    fireEvent.click(await screen.findByRole('button', { name: 'STL-0001' }));
    const drawer = await screen.findByRole('dialog', { name: 'Payment STL-0001' });
    fireEvent.click(
      await within(drawer)
        .findByRole('button', { name: 'Cancel payment' })
        .catch(() => within(drawer).findByRole('button', { name: 'Reject' })),
    );
    const inner = await screen.findAllByRole('dialog');
    expect(inner).toHaveLength(2);
    fireEvent.keyDown(inner[1]!, { key: 'Escape' });
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
