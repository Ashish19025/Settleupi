import { useId, useState, type FormEvent } from 'react';
import { isUpiKitError, isValidUtr, normalizeUtr, UTR_LENGTH } from '@upikit/core';

export interface UtrFormProps {
  /** Receives the normalized 12-digit UTR. Reject (throw) to show the error under the form. */
  onSubmit: (utr: string, payerName?: string) => Promise<void>;
  disabled?: boolean;
  className?: string;
}

const HINT = "Find the 12-digit UTR / UPI Ref No. in your UPI app's transaction details.";

function describeError(err: unknown): string {
  if (isUpiKitError(err)) {
    if (err.code === 'UTR_ALREADY_USED') {
      return 'This UTR has already been used for another payment. Check the number in your UPI app.';
    }
    if (err.code === 'PAYMENT_EXPIRED') return 'This payment link has expired.';
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}

/** Asks the payer for the UTR of the transfer they just made. */
export function UtrForm({ onSubmit, disabled, className }: UtrFormProps) {
  const id = useId();
  const [utr, setUtr] = useState('');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(value: string): string | null {
    const clean = normalizeUtr(value);
    if (!clean) return 'Enter the 12-digit UTR from your UPI app.';
    if (!/^\d+$/.test(clean)) return 'The UTR has digits only, no letters.';
    if (clean.length !== UTR_LENGTH)
      return `The UTR must be exactly ${UTR_LENGTH} digits (you entered ${clean.length}).`;
    if (!isValidUtr(clean))
      return 'That does not look like a real UTR. Check the number in your UPI app.';
    return null;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const problem = validate(utr);
    setFieldError(problem);
    setServerError(null);
    if (problem) return;
    setSubmitting(true);
    try {
      await onSubmit(normalizeUtr(utr), name.trim() || undefined);
    } catch (err) {
      setServerError(describeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const utrId = `${id}-utr`;
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const busy = submitting || disabled;

  return (
    <form
      className={`upk-form${className ? ` ${className}` : ''}`}
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="upk-field">
        <label htmlFor={utrId} className="upk-label">
          UTR / UPI Ref No.
        </label>
        <input
          id={utrId}
          className="upk-input upk-input--mono"
          inputMode="numeric"
          autoComplete="off"
          placeholder="4123 4567 8901"
          value={utr}
          disabled={busy}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${hintId} ${errId}` : hintId}
          onChange={(e) => {
            // Pasting "4123-4567 8901" should just work.
            setUtr(e.target.value.replace(/[\s-]/g, ''));
            if (fieldError) setFieldError(null);
          }}
        />
        <p id={hintId} className="upk-hint">
          {HINT}
        </p>
        {fieldError && (
          <p id={errId} className="upk-error" role="alert">
            {fieldError}
          </p>
        )}
      </div>
      <div className="upk-field">
        <label htmlFor={`${id}-name`} className="upk-label">
          Your name <span className="upk-optional">(optional)</span>
        </label>
        <input
          id={`${id}-name`}
          className="upk-input"
          autoComplete="name"
          value={name}
          disabled={busy}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {serverError && (
        <p className="upk-error upk-error--box" role="alert">
          {serverError}
        </p>
      )}
      <button
        type="submit"
        className="upk-button upk-button--primary upk-button--block"
        disabled={busy}
      >
        {submitting ? 'Submitting…' : 'Submit UTR'}
      </button>
    </form>
  );
}
