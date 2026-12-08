import { useCallback, useEffect, useRef, useState } from 'react';
import { isSettleUpiError } from '@settleupi/core';
import type { PublicPayment, UpiClient } from '@settleupi/core';

export interface UseUpiPaymentOptions {
  client: UpiClient;
  /** Polling interval while the payment is still open. Default 5000 ms. */
  pollMs?: number;
}

export interface UseUpiPaymentResult {
  payment: PublicPayment | null;
  /** True until the first response (or error) arrives. */
  loading: boolean;
  error: Error | null;
  /** Sends the UTR; resolves after the payment state has been updated, rejects on server errors. */
  submitUtr: (utr: string, payerName?: string) => Promise<void>;
  refresh: () => Promise<void>;
}

/** Statuses that can still change without the payer doing anything. */
function isOpen(payment: PublicPayment): boolean {
  return payment.status === 'created' || payment.status === 'submitted';
}

/**
 * Loads a payment by slug and keeps it fresh: polls while it is `created` or `submitted`
 * (and retries if the first load fails, unless the link does not exist), stops on a final state, skips polls while the tab is hidden (and catches up when it
 * becomes visible), and ignores any response that arrives after unmount.
 */
export function useUpiPayment(slug: string, options: UseUpiPaymentOptions): UseUpiPaymentResult {
  const { pollMs = 5000 } = options;
  const clientRef = useRef(options.client);
  clientRef.current = options.client;

  const [payment, setPayment] = useState<PublicPayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const loadRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const paymentRef = useRef<PublicPayment | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    paymentRef.current = null;
    setPayment(null);
    setError(null);
    setLoading(true);

    // Set when the server says the link does not exist; retrying cannot fix that.
    let gone = false;

    const schedule = () => {
      clearTimeout(timer);
      if (cancelled || gone) return;
      const current = paymentRef.current;
      // No payment yet means the first load failed (offline, server down): keep trying.
      if (current && !isOpen(current)) return;
      timer = setTimeout(tick, pollMs);
    };

    const load = async () => {
      clearTimeout(timer);
      try {
        const next = await clientRef.current.getPublicPayment(slug);
        if (cancelled) return;
        paymentRef.current = next;
        setPayment(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (isSettleUpiError(err) && err.code === 'NOT_FOUND') gone = true;
        setError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (!cancelled) {
          setLoading(false);
          schedule();
        }
      }
    };

    function tick() {
      if (typeof document !== 'undefined' && document.hidden) {
        schedule(); // skip this round, look again later
        return;
      }
      void load();
    }

    const onVisible = () => {
      if (!document.hidden && paymentRef.current && isOpen(paymentRef.current)) void load();
    };

    loadRef.current = load;
    void load();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible);
      }
    };
  }, [slug, pollMs]);

  const refresh = useCallback(() => loadRef.current(), []);

  const submitUtr = useCallback(
    async (utr: string, payerName?: string) => {
      const next = await clientRef.current.submitUtr(slug, { utr, payerName: payerName ?? null });
      paymentRef.current = next;
      setPayment(next);
      setError(null);
    },
    [slug],
  );

  return { payment, loading, error, submitUtr, refresh };
}
