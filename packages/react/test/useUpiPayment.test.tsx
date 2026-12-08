import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { SettleUpiError, type PublicPayment } from '@settleupi/core';
import { useUpiPayment } from '../src';
import { fakeClient, makePayment } from './helpers';

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useUpiPayment', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    setHidden(false);
    vi.useRealTimers();
  });

  it('loads, then polls while open and stops at a terminal status', async () => {
    const statuses: PublicPayment['status'][] = ['created', 'submitted', 'approved'];
    const get = vi.fn(async () =>
      makePayment({ status: statuses[Math.min(get.mock.calls.length - 1, 2)] }),
    );
    const { result } = renderHook(() =>
      useUpiPayment('abc123', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    expect(result.current.loading).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.payment?.status).toBe('created');
    expect(result.current.loading).toBe(false);

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.payment?.status).toBe('submitted');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.payment?.status).toBe('approved');
    expect(get).toHaveBeenCalledTimes(3);

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('does not poll a payment that is already final', async () => {
    const get = vi.fn(async () => makePayment({ status: 'rejected' }));
    renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 500 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('skips polls while the tab is hidden and refreshes when it returns', async () => {
    const get = vi.fn(async () => makePayment());
    renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(get).toHaveBeenCalledTimes(1);

    act(() => setHidden(true));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(get).toHaveBeenCalledTimes(1);

    act(() => setHidden(false));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('stops polling and ignores late responses after unmount', async () => {
    let finish!: (p: PublicPayment) => void;
    const get = vi
      .fn()
      .mockImplementationOnce(() => new Promise<PublicPayment>((r) => (finish = r)))
      .mockResolvedValue(makePayment());
    const { result, unmount } = renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    unmount();
    await act(async () => finish(makePayment()));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current.payment).toBeNull();
  });

  it('reports a load error, and refresh() retries', async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(makePayment());
    const { result } = renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.error?.message).toBe('offline');
    expect(result.current.payment).toBeNull();
    await act(() => result.current.refresh());
    expect(result.current.error).toBeNull();
    expect(result.current.payment?.slug).toBe('abc123');
  });

  it('keeps polling after a transient error once a payment is loaded', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(makePayment())
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValue(makePayment({ status: 'approved' }));
    const { result } = renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.error?.message).toBe('blip');
    expect(result.current.payment?.status).toBe('created');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.payment?.status).toBe('approved');
    expect(result.current.error).toBeNull();
  });

  it('submitUtr updates the payment and rethrows server errors', async () => {
    const submit = vi
      .fn()
      .mockResolvedValueOnce(makePayment({ status: 'submitted', utrSubmitted: true }))
      .mockRejectedValueOnce(new Error('nope'));
    const { result } = renderHook(() =>
      useUpiPayment('abc123', {
        client: fakeClient({ getPublicPayment: async () => makePayment(), submitUtr: submit }),
        pollMs: 1000,
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => result.current.submitUtr('412345678901', 'Ravi'));
    expect(submit).toHaveBeenCalledWith('abc123', { utr: '412345678901', payerName: 'Ravi' });
    expect(result.current.payment?.status).toBe('submitted');
    await expect(result.current.submitUtr('412345678902')).rejects.toThrow('nope');
  });

  it('retries when the first load fails, then recovers', async () => {
    const get = vi
      .fn<() => Promise<PublicPayment>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(makePayment());
    const { result } = renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.error?.message).toBe('offline');
    expect(result.current.payment).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
    expect(result.current.payment?.status).toBe('created');
  });

  it('stops asking when the link does not exist', async () => {
    const get = vi.fn(async (): Promise<PublicPayment> => {
      throw new SettleUpiError('NOT_FOUND', 'Payment link not found.');
    });
    const { result } = renderHook(() =>
      useUpiPayment('a', { client: fakeClient({ getPublicPayment: get }), pollMs: 1000 }),
    );
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(result.current.error?.message).toBe('Payment link not found.');
    expect(get).toHaveBeenCalledTimes(1);
  });
});
