import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { UpiCheckout } from '../src';
import { makeClient, makePayment } from './helpers';

afterEach(() => jest.restoreAllMocks());

it('shows details and completes the UTR flow', async () => {
  const announce = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => {});
  const { client } = makeClient();
  const onStatusChange = jest.fn();
  await render(<UpiCheckout slug="abc" client={client} onStatusChange={onStatusChange} />);

  expect(await screen.findByText('Test Shop')).toBeTruthy();
  expect(screen.getByText('₹499')).toBeTruthy();
  expect(screen.getByText(/UPK-123/)).toBeTruthy();
  expect(screen.getByText('Google Pay')).toBeTruthy();
  expect(screen.getByTestId('upi-qr')).toBeTruthy();
  expect(screen.getByText('shop@okaxis')).toBeTruthy();
  expect(screen.queryByLabelText('Copy UPI ID')).toBeNull();

  await fireEvent.changeText(screen.getByLabelText('UTR, 12 digits'), '412345678901');
  await fireEvent.press(screen.getByLabelText('Submit UTR'));
  await act(async () => {});

  expect(client.submitUtr).toHaveBeenCalledWith('abc', { utr: '412345678901', payerName: null });
  expect(await screen.findByText(/We have your UTR/)).toBeTruthy();
  expect(screen.queryByLabelText('Submit UTR')).toBeNull();
  expect(onStatusChange).toHaveBeenLastCalledWith(
    'submitted',
    expect.objectContaining({ slug: 'abc' }),
  );
  expect(announce).toHaveBeenCalled();
});

it('copies the UPI ID when a handler is given', async () => {
  const copy = jest.fn();
  await render(<UpiCheckout slug="abc" client={makeClient().client} copyToClipboard={copy} />);
  await fireEvent.press(await screen.findByLabelText('Copy UPI ID'));
  expect(copy).toHaveBeenCalledWith('shop@okaxis');
});

it.each([
  ['approved', /confirmed/],
  ['rejected', /could not match/],
  ['cancelled', /no longer valid/],
] as const)('renders the %s state without payment actions', async (status, text) => {
  const { client } = makeClient(makePayment({ status }));
  await render(<UpiCheckout slug="abc" client={client} />);
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.queryByText('Google Pay')).toBeNull();
});

it('treats a created payment past expiry as expired', async () => {
  const { client } = makeClient(makePayment({ expiresAt: '2000-01-01T00:00:00.000Z' }));
  await render(<UpiCheckout slug="abc" client={client} />);
  expect(await screen.findByText(/no longer valid/)).toBeTruthy();
  expect(screen.queryByLabelText('Submit UTR')).toBeNull();
});

it('shows a friendly error when loading fails', async () => {
  const { client } = makeClient();
  client.getPublicPayment.mockRejectedValue(new Error('x'));
  await render(<UpiCheckout slug="abc" client={client} />);
  expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
});

it('creates a client from baseUrl', async () => {
  const fetchMock = jest.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(makePayment()),
  }));
  const original = globalThis.fetch;
  globalThis.fetch = fetchMock as never;
  try {
    await render(<UpiCheckout slug="abc" baseUrl="http://x.test/api/" />);
    expect(await screen.findByText('Test Shop')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://x.test/api/public/payments/abc',
      expect.anything(),
    );
  } finally {
    globalThis.fetch = original;
  }
});
