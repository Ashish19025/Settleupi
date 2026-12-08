import { useEffect, useState, type FormEvent } from 'react';
import { isValidVpa, normalizeVpa } from '@settleupi/core';
import { api, errorMessage, type Settings } from '../api';
import { ErrorBanner, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useToast } from '../toast';

interface Errors {
  payeeVpa?: string;
  payeeName?: string;
  merchantCode?: string;
  defaultExpiryMinutes?: string;
}

function validate(v: {
  payeeVpa: string;
  payeeName: string;
  merchantCode: string;
  expiry: string;
}): Errors {
  const errors: Errors = {};
  if (!isValidVpa(v.payeeVpa.trim())) errors.payeeVpa = 'Enter a valid UPI ID like name@bank.';
  if (!v.payeeName.trim()) errors.payeeName = 'Enter the name shown to payers.';
  else if (v.payeeName.trim().length > 50) errors.payeeName = 'Keep the name to 50 characters.';
  if (v.merchantCode.trim() && !/^\d{4}$/.test(v.merchantCode.trim())) {
    errors.merchantCode = 'The merchant code is 4 digits, or leave it empty.';
  }
  const minutes = Number(v.expiry);
  if (v.expiry.trim() === '' || !Number.isInteger(minutes) || minutes < 0 || minutes > 525_600) {
    errors.defaultExpiryMinutes = 'Enter whole minutes (0 = links never expire).';
  }
  return errors;
}

export function SettingsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => api.getSettings(), []);
  const [payeeVpa, setVpa] = useState('');
  const [payeeName, setName] = useState('');
  const [merchantCode, setCode] = useState('');
  const [expiry, setExpiry] = useState('0');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setVpa(data.payeeVpa);
    setName(data.payeeName);
    setCode(data.merchantCode ?? '');
    setExpiry(String(data.defaultExpiryMinutes));
  }, [data]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate({ payeeVpa, payeeName, merchantCode, expiry });
    setErrors(found);
    setSaveError(null);
    if (Object.keys(found).length > 0) return;
    const next: Settings = {
      payeeVpa: normalizeVpa(payeeVpa.trim()),
      payeeName: payeeName.trim(),
      merchantCode: merchantCode.trim() || null,
      defaultExpiryMinutes: Number(expiry),
    };
    setSaving(true);
    try {
      await api.saveSettings(next);
      toast('Settings saved');
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof Errors) => ({
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `${key}-error` : `${key}-hint`,
  });
  const fieldError = (key: keyof Errors) =>
    errors[key] ? (
      <p id={`${key}-error`} className="field__error" role="alert">
        {errors[key]}
      </p>
    ) : null;

  return (
    <>
      <PageHeader title="Settings" subtitle="Where payers send the money, and how links behave." />
      {error && <ErrorBanner message={error.message} onRetry={reload} />}
      {loading && !data ? (
        <Skeleton className="skeleton--form" />
      ) : (
        <form className="card form-card" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="payeeVpa">Your UPI ID</label>
            <input
              id="payeeVpa"
              value={payeeVpa}
              onChange={(e) => setVpa(e.target.value)}
              placeholder="yourname@bank"
              autoComplete="off"
              {...field('payeeVpa')}
            />
            <p id="payeeVpa-hint" className="field__hint">
              Payers pay this ID directly. SettleUPI never touches the money.
            </p>
            {fieldError('payeeVpa')}
          </div>
          <div className="field">
            <label htmlFor="payeeName">Payee name</label>
            <input
              id="payeeName"
              value={payeeName}
              onChange={(e) => setName(e.target.value)}
              placeholder="Asha Stores"
              {...field('payeeName')}
            />
            <p id="payeeName-hint" className="field__hint">
              Shown in the payer&apos;s UPI app. Match the name on your bank account.
            </p>
            {fieldError('payeeName')}
          </div>
          <div className="field">
            <label htmlFor="merchantCode">Merchant category code (optional)</label>
            <input
              id="merchantCode"
              value={merchantCode}
              onChange={(e) => setCode(e.target.value)}
              inputMode="numeric"
              maxLength={4}
              placeholder="e.g. 5411"
              {...field('merchantCode')}
            />
            <p id="merchantCode-hint" className="field__hint">
              Only for registered merchant UPI IDs. Leave empty for a personal UPI ID.
            </p>
            {fieldError('merchantCode')}
          </div>
          <div className="field">
            <label htmlFor="defaultExpiryMinutes">Default link expiry (minutes)</label>
            <input
              id="defaultExpiryMinutes"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              inputMode="numeric"
              {...field('defaultExpiryMinutes')}
            />
            <p id="defaultExpiryMinutes-hint" className="field__hint">
              0 means links never expire. You can override this per payment.
            </p>
            {fieldError('defaultExpiryMinutes')}
          </div>
          {saveError && (
            <p className="form-error" role="alert">
              {saveError}
            </p>
          )}
          <div>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}
    </>
  );
}
