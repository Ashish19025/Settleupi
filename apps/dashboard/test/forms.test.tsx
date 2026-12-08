import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { makePayment, mockApi, renderApp, signIn } from './helpers';

const SETTINGS = {
  payeeVpa: 'asha@okaxis',
  payeeName: 'Asha Stores',
  merchantCode: null,
  defaultExpiryMinutes: 60,
};

describe('new payment', () => {
  it('validates the amount before calling the API', async () => {
    signIn();
    const api = mockApi({ 'GET /settings': () => ({ body: SETTINGS }) });
    renderApp('/payments/new');
    const amount = await screen.findByLabelText('Amount (₹)');

    fireEvent.click(screen.getByRole('button', { name: 'Create payment link' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Enter an amount/);

    fireEvent.change(amount, { target: { value: '12.345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create payment link' }));
    expect(screen.getByRole('alert').textContent).toMatch(/not a valid amount/);

    fireEvent.change(amount, { target: { value: '0.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create payment link' }));
    expect(screen.getByRole('alert').textContent).toMatch(/between/);

    expect(api.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('creates the payment and shows the shareable link, QR and share actions', async () => {
    signIn();
    const created = makePayment({ status: 'created', utr: null, slug: 'abc123xyz' });
    const api = mockApi({
      'GET /settings': () => ({ body: SETTINGS }),
      'POST /payments': () => ({ status: 201, body: created }),
    });
    renderApp('/payments/new');
    fireEvent.change(await screen.findByLabelText('Amount (₹)'), { target: { value: '499.50' } });
    fireEvent.change(screen.getByLabelText('Note (shown to the payer)'), {
      target: { value: 'Order 42' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create payment link' }));

    const link = (await screen.findByLabelText('Shareable link')) as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/pay/abc123xyz`);
    expect(screen.getByRole('img', { name: 'QR code for the payment link' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href')).toMatch(
      /^https:\/\/wa\.me\/\?text=.*abc123xyz/,
    );
    expect(screen.getByRole('link', { name: 'Open payer page' }).getAttribute('href')).toBe(
      link.value,
    );

    const post = api.calls.find((c) => c.method === 'POST' && c.path === '/payments');
    expect(post?.body).toMatchObject({
      amountPaise: 49950,
      note: 'Order 42',
      expiresInMinutes: 60,
    });
  });

  it('shows the server error when creation fails', async () => {
    signIn();
    mockApi({
      'GET /settings': () => ({ body: SETTINGS }),
      'POST /payments': () => ({
        status: 400,
        body: { error: { code: 'VALIDATION_ERROR', message: 'Set up your UPI ID first.' } },
      }),
    });
    renderApp('/payments/new');
    fireEvent.change(await screen.findByLabelText('Amount (₹)'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create payment link' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Set up your UPI ID first/);
  });
});

describe('settings', () => {
  it('loads current settings and validates before saving', async () => {
    signIn();
    const api = mockApi({ 'GET /settings': () => ({ body: SETTINGS }) });
    renderApp('/settings');
    const vpa = (await screen.findByLabelText('Your UPI ID')) as HTMLInputElement;
    await waitFor(() => expect(vpa.value).toBe('asha@okaxis'));

    fireEvent.change(vpa, { target: { value: 'not-a-vpa' } });
    fireEvent.change(screen.getByLabelText('Payee name'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Merchant category code/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/Default link expiry/), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Enter a valid UPI ID like name@bank.',
      'Enter the name shown to payers.',
      'The merchant code is 4 digits, or leave it empty.',
      'Enter whole minutes (0 = links never expire).',
    ]);
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('saves valid settings and confirms with a toast', async () => {
    signIn();
    const api = mockApi({
      'GET /settings': () => ({ body: SETTINGS }),
      'PUT /settings': (req) => ({ body: req.body }),
    });
    renderApp('/settings');
    const vpa = (await screen.findByLabelText('Your UPI ID')) as HTMLInputElement;
    await waitFor(() => expect(vpa.value).toBe('asha@okaxis'));
    fireEvent.change(vpa, { target: { value: ' Shop@OkAxis ' } });
    fireEvent.change(screen.getByLabelText(/Merchant category code/), {
      target: { value: '5411' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved')).toBeTruthy();
    const put = api.calls.find((c) => c.method === 'PUT');
    expect(put?.body).toEqual({
      payeeVpa: 'shop@okaxis',
      payeeName: 'Asha Stores',
      merchantCode: '5411',
      defaultExpiryMinutes: 60,
    });
  });
});

describe('reconcile', () => {
  const line = {
    row: 3,
    date: '2026-12-08',
    narration: 'UPI/412345678901/Ravi',
    creditPaise: 49950,
    debitPaise: 0,
    utrCandidates: ['412345678901'],
  };
  const report = {
    results: [
      {
        paymentId: 'p1',
        reference: 'STL-0001',
        utr: '412345678901',
        expectedPaise: 49950,
        outcome: 'matched',
        line,
      },
      {
        paymentId: 'p2',
        reference: 'STL-0002',
        utr: '412345678902',
        expectedPaise: 10000,
        outcome: 'amount_mismatch',
        line: { ...line, row: 4, creditPaise: 9000 },
      },
      {
        paymentId: 'p3',
        reference: 'STL-0003',
        utr: '412345678903',
        expectedPaise: 5000,
        outcome: 'not_found',
        line: null,
      },
    ],
    alreadyApproved: [
      {
        paymentId: 'p0',
        reference: 'STL-0000',
        utr: '412345678900',
        expectedPaise: 25000,
        line: { ...line, row: 2, narration: 'UPI/412345678900/Old', creditPaise: 25000 },
      },
    ],
    unmatchedCredits: [{ ...line, row: 9, narration: 'NEFT from someone', creditPaise: 7000 }],
    summary: {
      matched: 1,
      amountMismatch: 1,
      notFound: 1,
      unmatchedCredits: 1,
      alreadyApproved: 1,
    },
    applied: [],
    columns: { date: 'Date', narration: 'Narration', credit: 'Credit' },
    skipped: [{ row: 12, reason: 'Amount is not a number' }],
  };

  it('previews every section, then applies the matched payments', async () => {
    signIn();
    const api = mockApi({
      'POST /reconcile': (req) => {
        const apply = (req.body as { apply?: boolean }).apply;
        return { body: apply ? { ...report, applied: ['p1'] } : report };
      },
    });
    renderApp('/reconcile');
    expect(screen.getByText(/sent only to your own SettleUPI server/)).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Choose a CSV file or paste/);

    fireEvent.change(screen.getByLabelText('Or paste the CSV'), {
      target: { value: 'Date,Narration,Credit\n...' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    for (const name of [
      'Matched',
      'Amount mismatch',
      'Not found',
      'Already approved',
      'Unmatched credits',
      'Skipped rows',
    ]) {
      expect(await screen.findByRole('region', { name })).toBeTruthy();
    }
    expect(
      within(screen.getByRole('region', { name: 'Amount mismatch' })).getByText('₹90'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Already approved' })).getByText('STL-0000'),
    ).toBeTruthy();
    expect(screen.getByText(/Amount is not a number/)).toBeTruthy();
    expect(screen.getByText('narration = Narration')).toBeTruthy();
    expect(api.calls.filter((c) => c.path === '/reconcile')).toHaveLength(1);
    expect(
      (api.calls.find((c) => c.path === '/reconcile')!.body as { apply?: boolean }).apply,
    ).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Approve 1 matched' }));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve 1' }));

    expect(await screen.findByText('Approved 1 payment.')).toBeTruthy();
    const applyCall = api.calls.filter((c) => c.path === '/reconcile')[1];
    expect(applyCall?.body).toMatchObject({ apply: true });
    expect(screen.queryByRole('button', { name: 'Approve 1 matched' })).toBeNull();
  });

  it('reads a dropped or chosen file', async () => {
    signIn();
    const api = mockApi({ 'POST /reconcile': () => ({ body: report }) });
    renderApp('/reconcile');
    const input = (await screen.findByLabelText('Statement CSV file')) as HTMLInputElement;
    const file = new File(['Date,Narration,Credit\nx'], 'statement.csv', { type: 'text/csv' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('Loaded: statement.csv')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByRole('region', { name: 'Matched' });
    expect((api.calls.find((c) => c.path === '/reconcile')!.body as { csv: string }).csv).toContain(
      'Date,Narration,Credit',
    );
  });
});

describe('public pay page', () => {
  it('renders the checkout without auth or dashboard chrome', async () => {
    // Deliberately not signed in: no token must be required or sent.
    const api = mockApi({
      'GET /public/payments/abc123': () => ({
        body: {
          slug: 'abc123',
          reference: 'STL-0001',
          amountPaise: 49950,
          currency: 'INR',
          payeeName: 'Asha Stores',
          payeeVpa: 'asha@okaxis',
          note: null,
          status: 'created',
          expiresAt: null,
          upiUri: 'upi://pay?pa=asha%40okaxis&pn=Asha&am=499.50&cu=INR',
          utrSubmitted: false,
          createdAt: '2026-12-08T08:00:00.000Z',
        },
      }),
    });
    renderApp('/pay/abc123');
    expect(await screen.findByText('₹499.50')).toBeTruthy();
    expect(screen.getByLabelText(/UTR \/ UPI Ref No/)).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).toBeNull();
    expect(api.calls.every((c) => !c.headers.Authorization)).toBe(true);
  });
});
