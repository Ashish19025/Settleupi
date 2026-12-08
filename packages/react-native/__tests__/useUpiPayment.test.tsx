import { AppState } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useUpiPayment } from '../src';
import { SettleUpiError } from '@settleupi/core';
import { makeClient, makePayment } from './helpers';

type Listener = (s: string) => void;
let listeners: Listener[];

beforeEach(() => {
  jest.useFakeTimers();
  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: Listener) => {
    listeners.push(l);
    return { remove: () => (listeners = listeners.filter((x) => x !== l)) };
  }) as never);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const flush = () => act(async () => {});
const tick = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

it('loads then polls until a terminal status', async () => {
  const { client, set } = makeClient();
  const { result } = await renderHook(() => useUpiPayment('abc', { client, pollMs: 1000 }));
  await flush();
  expect(result.current.payment?.status).toBe('created');
  expect(result.current.loading).toBe(false);
  await tick(1000);
  expect(client.getPublicPayment).toHaveBeenCalledTimes(2);

  set(makePayment({ status: 'approved' }));
  await tick(1000);
  expect(result.current.payment?.status).toBe('approved');
  const calls = client.getPublicPayment.mock.calls.length;
  await tick(5000);
  expect(client.getPublicPayment).toHaveBeenCalledTimes(calls);
});

it('pauses in the background and refreshes on foreground', async () => {
  const { client } = makeClient();
  await renderHook(() => useUpiPayment('abc', { client, pollMs: 1000 }));
  await flush();
  await act(async () => listeners.forEach((l) => l('background')));
  const before = client.getPublicPayment.mock.calls.length;
  await tick(5000);
  expect(client.getPublicPayment).toHaveBeenCalledTimes(before);
  await act(async () => listeners.forEach((l) => l('active')));
  expect(client.getPublicPayment.mock.calls.length).toBe(before + 1);
});

it('submitUtr updates the payment', async () => {
  const { client } = makeClient();
  const { result } = await renderHook(() => useUpiPayment('abc', { client }));
  await flush();
  await act(async () => result.current.submitUtr('412345678901', 'Asha'));
  expect(client.submitUtr).toHaveBeenCalledWith('abc', { utr: '412345678901', payerName: 'Asha' });
  expect(result.current.payment?.status).toBe('submitted');
});

it('exposes errors and stops polling on unmount', async () => {
  const { client } = makeClient();
  client.getPublicPayment.mockRejectedValue(new Error('boom'));
  const { result, unmount } = await renderHook(() =>
    useUpiPayment('abc', { client, pollMs: 1000 }),
  );
  await flush();
  expect(result.current.error?.message).toBe('boom');
  await unmount();
  const calls = client.getPublicPayment.mock.calls.length;
  await tick(5000);
  expect(client.getPublicPayment).toHaveBeenCalledTimes(calls);
  expect(listeners).toHaveLength(0);
});

it('keeps retrying after a failed first load, but stops on NOT_FOUND', async () => {
  const { client } = makeClient();
  client.getPublicPayment.mockRejectedValueOnce(new Error('offline'));
  const { result } = await renderHook(() => useUpiPayment('abc', { client, pollMs: 1000 }));
  await flush();
  expect(result.current.error?.message).toBe('offline');
  await tick(1000);
  expect(result.current.error).toBeNull();
  expect(result.current.payment?.status).toBe('created');

  const missing = makeClient();
  missing.client.getPublicPayment.mockRejectedValue(new SettleUpiError('NOT_FOUND', 'gone'));
  const gone = await renderHook(() =>
    useUpiPayment('nope', { client: missing.client, pollMs: 1000 }),
  );
  await flush();
  await tick(5000);
  expect(gone.result.current.error?.message).toBe('gone');
  expect(missing.client.getPublicPayment).toHaveBeenCalledTimes(1);
});
