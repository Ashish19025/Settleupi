import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isTerminal, isSettleUpiError, type PublicPayment, type UpiClient } from '@settleupi/core';

export interface UseUpiPaymentOptions {
  client: UpiClient;
  /** Poll interval while the payment is created/submitted. Default 5000 ms. */
  pollMs?: number;
}

export interface UseUpiPaymentResult {
  payment: PublicPayment | null;
  loading: boolean;
  error: Error | null;
  submitUtr: (utr: string, payerName?: string) => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Loads a payment by slug and keeps it fresh: polls while it can still change, stops on a
 * terminal status, pauses while the app is in the background and refreshes on return.
 */
export function useUpiPayment(
  slug: string,
  { client, pollMs = 5000 }: UseUpiPaymentOptions,
): UseUpiPaymentResult {
  const [payment, setPayment] = useState<PublicPayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);
  const [active, setActive] = useState(AppState.currentState !== 'background');

  const refresh = useCallback(async () => {
    try {
      const next = await client.getPublicPayment(slug);
      if (!mounted.current) return;
      setPayment(next);
      setError(null);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [client, slug]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state !== 'background'));
    return () => sub.remove();
  }, []);

  const terminal = payment ? isTerminal(payment.status) : false;
  // A link that does not exist will not start existing; stop asking. Other errors
  // (offline, server down) keep polling so the page recovers by itself.
  const gone = isSettleUpiError(error) && error.code === 'NOT_FOUND';

  // Fetch on mount, and again whenever the app returns to the foreground.
  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  useEffect(() => {
    if (!active || terminal || gone) return;
    const id = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(id);
  }, [active, terminal, gone, pollMs, refresh]);

  const submitUtr = useCallback(
    async (utr: string, payerName?: string) => {
      const next = await client.submitUtr(slug, { utr, payerName: payerName ?? null });
      if (mounted.current) {
        setPayment(next);
        setError(null);
      }
    },
    [client, slug],
  );

  return { payment, loading, error, submitUtr, refresh };
}
