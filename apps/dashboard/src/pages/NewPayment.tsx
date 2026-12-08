import { useEffect, useState, type FormEvent } from 'react';
import {
  assertAmountPaise,
  formatInr,
  toPaise,
  SettleUpiError,
  type Payment,
} from '@settleupi/core';
import { CopyButton, UpiQrCode } from '@settleupi/react';
import { api, client, errorMessage } from '../api';
import { PageHeader } from '../components/ui';
import { payerLink } from '../format';
import { useToast } from '../toast';

const EXPIRY_OPTIONS = [
  { value: 0, label: 'Never' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour' },
  { value: 1440, label: '24 hours' },
  { value: 10080, label: '7 days' },
];

function parseAmount(text: string): { paise?: number; error?: string } {
  if (!text.trim()) return { error: 'Enter an amount.' };
  try {
    const paise = toPaise(text);
    assertAmountPaise(paise);
    return { paise };
  } catch (err) {
    return { error: err instanceof SettleUpiError ? err.message : 'Enter a valid amount.' };
  }
}

function Created({ payment, onAnother }: { payment: Payment; onAnother: () => void }) {
  const link = payerLink(payment.slug);
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(
    `Please pay ${formatInr(payment.amountPaise)} to ${payment.payeeName}: ${link}`,
  )}`;
  return (
    <section className="card created" aria-labelledby="created-title">
      <h2 id="created-title">Payment link ready</h2>
      <p className="muted">
        {formatInr(payment.amountPaise, { decimals: 'always' })} · {payment.reference}
      </p>
      <div className="created__qr">
        <UpiQrCode value={link} size={200} title="QR code for the payment link" />
      </div>
      <label className="field" htmlFor="share-link">
        <span className="field__label">Shareable link</span>
        <input id="share-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className="actions">
        <CopyButton text={link}>Copy link</CopyButton>
        <a className="btn" href={whatsapp} target="_blank" rel="noreferrer">
          Share on WhatsApp
        </a>
        <a className="btn" href={link} target="_blank" rel="noreferrer">
          Open payer page
        </a>
        <button type="button" className="btn btn--primary" onClick={onAnother}>
          Create another
        </button>
      </div>
    </section>
  );
}

export function NewPaymentPage() {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [expiry, setExpiry] = useState(0);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Payment | null>(null);

  // Preselect the merchant's default expiry; failure here is not worth a banner.
  useEffect(() => {
    let cancelled = false;
    api.getSettings().then(
      (s) => !cancelled && setExpiry(s.defaultExpiryMinutes),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { paise, error } = parseAmount(amount);
    setAmountError(error ?? null);
    setSubmitError(null);
    if (paise === undefined) return;
    setBusy(true);
    try {
      const payment = await client.createPayment({
        amountPaise: paise,
        note: note.trim() || null,
        customerName: customerName.trim() || null,
        customerContact: customerContact.trim() || null,
        expiresInMinutes: expiry || null,
      });
      setCreated(payment);
      toast('Payment link created');
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCreated(null);
    setAmount('');
    setNote('');
    setCustomerName('');
    setCustomerContact('');
  }

  if (created) {
    return (
      <>
        <PageHeader title="New payment" />
        <Created payment={created} onAnother={reset} />
      </>
    );
  }

  return (
    <>
      <PageHeader title="New payment" subtitle="Create a link or QR for one customer's payment." />
      <form className="card form-card" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="amount">Amount (₹)</label>
          <div className="input-prefix">
            <span aria-hidden="true">₹</span>
            <input
              id="amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setAmountError(null);
              }}
              placeholder="499.50"
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? 'amount-error' : undefined}
            />
          </div>
          {amountError && (
            <p id="amount-error" className="field__error" role="alert">
              {amountError}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="note">Note (shown to the payer)</label>
          <input
            id="note"
            value={note}
            maxLength={80}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Order #42"
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="customerName">Customer name</label>
            <input
              id="customerName"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="customerContact">Customer phone or email</label>
            <input
              id="customerContact"
              value={customerContact}
              onChange={(e) => setCustomerContact(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="expiry">Link expires</label>
          <select id="expiry" value={expiry} onChange={(e) => setExpiry(Number(e.target.value))}>
            {EXPIRY_OPTIONS.some((o) => o.value === expiry) ? null : (
              <option value={expiry}>{expiry} minutes</option>
            )}
            {EXPIRY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        {submitError && (
          <p className="form-error" role="alert">
            {submitError}
          </p>
        )}
        <div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create payment link'}
          </button>
        </div>
      </form>
    </>
  );
}
