import { useEffect, useMemo, useRef } from 'react';
import {
  createUpiClient,
  effectiveStatus,
  formatInr,
  isSettleUpiError,
  type PaymentStatus,
  type UpiClient,
} from '@settleupi/core';
import { CopyButton } from './CopyButton';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { UpiPayButton } from './UpiPayButton';
import { UpiQrCode } from './UpiQrCode';
import { UtrForm } from './UtrForm';
import { useUpiPayment } from './useUpiPayment';

interface BaseProps {
  /** The payment's public slug, the last part of `/pay/<slug>`. */
  slug: string;
  onStatusChange?: (status: PaymentStatus) => void;
  /** Polling interval in ms while the payment is open. Default 5000. */
  pollMs?: number;
  className?: string;
}

/** Pass either a ready-made `client` or a `baseUrl` (the client is then created for you). */
export type UpiCheckoutProps = BaseProps &
  ({ client: UpiClient; baseUrl?: never } | { baseUrl: string; client?: never });

const CLOSED_MESSAGES: Partial<Record<PaymentStatus, { title: string; body: string }>> = {
  rejected: {
    title: 'Payment not accepted',
    body: 'The merchant could not confirm this payment. If you were charged, contact them with your UTR.',
  },
  expired: {
    title: 'This payment link has expired',
    body: 'Please ask the merchant for a new link. Do not pay using this page.',
  },
  cancelled: {
    title: 'This payment was cancelled',
    body: 'The merchant cancelled this request. Please do not pay it.',
  },
};

/** The complete payer page: amount, QR, pay buttons, UTR form and the status that follows. */
export function UpiCheckout(props: UpiCheckoutProps) {
  const { slug, baseUrl, onStatusChange, pollMs, className } = props;
  const suppliedClient = props.client;
  const client = useMemo(
    () => suppliedClient ?? createUpiClient({ baseUrl: baseUrl ?? '' }),
    [suppliedClient, baseUrl],
  );
  const { payment, loading, error, submitUtr, refresh } = useUpiPayment(slug, { client, pollMs });

  const status = payment ? effectiveStatus(payment) : null;
  const lastStatus = useRef<PaymentStatus | null>(null);
  const callback = useRef(onStatusChange);
  callback.current = onStatusChange;
  useEffect(() => {
    if (status && status !== lastStatus.current) {
      lastStatus.current = status;
      callback.current?.(status);
    }
  }, [status]);

  const root = `stl-root stl-checkout${className ? ` ${className}` : ''}`;

  if (!payment || !status) {
    if (loading) {
      return (
        <section className={root} aria-busy="true" aria-label="Loading payment">
          <div className="stl-skeleton stl-skeleton--title" />
          <div className="stl-skeleton stl-skeleton--amount" />
          <div className="stl-skeleton stl-skeleton--qr" />
        </section>
      );
    }
    const notFound = isSettleUpiError(error) && error.code === 'NOT_FOUND';
    return (
      <section className={root}>
        <div className="stl-notice stl-notice--error" role="alert">
          <h2 className="stl-notice__title">
            {notFound ? "This payment link isn't valid" : "Couldn't load this payment"}
          </h2>
          <p>
            {notFound
              ? 'Check the link you were sent, or ask the merchant for a new one.'
              : (error?.message ?? 'Please check your connection and try again.')}
          </p>
          {!notFound && (
            <button
              type="button"
              className="stl-button stl-button--secondary"
              onClick={() => void refresh()}
            >
              Try again
            </button>
          )}
        </div>
      </section>
    );
  }

  const amount = formatInr(payment.amountPaise, { decimals: 'always' });
  const closed = CLOSED_MESSAGES[status];

  return (
    <section className={root} aria-label={`Payment to ${payment.payeeName}`}>
      <header className="stl-checkout__header">
        <p className="stl-checkout__payee">
          Pay <strong>{payment.payeeName}</strong>
        </p>
        <PaymentStatusBadge status={status} />
      </header>
      <p className="stl-checkout__amount" aria-label={`Amount ${amount}`}>
        {amount}
      </p>
      <p className="stl-checkout__meta">
        {payment.note ? <span>{payment.note} · </span> : null}
        <span>Ref {payment.reference}</span>
      </p>

      {status === 'approved' && (
        <div className="stl-notice stl-notice--success" role="status">
          <h2 className="stl-notice__title">Payment received</h2>
          <p>
            {payment.payeeName} has confirmed your payment of {amount}. Thank you!
          </p>
        </div>
      )}

      {status === 'submitted' && (
        <div className="stl-notice stl-notice--info" role="status">
          <h2 className="stl-notice__title">We&apos;ve received your UTR</h2>
          <p>
            The merchant will confirm shortly. You can keep this page open; it updates by itself.
          </p>
        </div>
      )}

      {closed && (
        <div className="stl-notice stl-notice--error" role="status">
          <h2 className="stl-notice__title">{closed.title}</h2>
          <p>{closed.body}</p>
        </div>
      )}

      {status === 'created' && (
        <>
          <div className="stl-checkout__qr">
            <UpiQrCode value={payment.upiUri} />
            <p className="stl-hint stl-desktop-hint">
              Scan with any UPI app (GPay, PhonePe, Paytm, BHIM…)
            </p>
          </div>
          <div className="stl-pay-actions">
            <UpiPayButton uri={payment.upiUri} className="stl-button--block" />
            <div className="stl-pay-actions__apps">
              <UpiPayButton uri={payment.upiUri} app="gpay">
                GPay
              </UpiPayButton>
              <UpiPayButton uri={payment.upiUri} app="phonepe">
                PhonePe
              </UpiPayButton>
              <UpiPayButton uri={payment.upiUri} app="paytm">
                Paytm
              </UpiPayButton>
            </div>
          </div>
          <div className="stl-checkout__vpa">
            <span>
              UPI ID <code>{payment.payeeVpa}</code>
            </span>
            <CopyButton text={payment.payeeVpa}>Copy UPI ID</CopyButton>
          </div>

          <div className="stl-divider">
            <span>After paying</span>
          </div>
          <h2 className="stl-checkout__step">Enter your UTR</h2>
          <UtrForm onSubmit={submitUtr} />
        </>
      )}
    </section>
  );
}
