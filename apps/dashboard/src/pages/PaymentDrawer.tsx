import { useState, type FormEvent } from 'react';
import {
  canTransition,
  effectiveStatus,
  formatInr,
  type Payment,
  type PaymentEventType,
  type PaymentWithEvents,
} from '@settleupi/core';
import { CopyButton, PaymentStatusBadge } from '@settleupi/react';
import { client, errorMessage } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Dialog } from '../components/Dialog';
import { ErrorBanner, Skeleton } from '../components/ui';
import { formatDateTime, payerLink } from '../format';
import { useAsync } from '../hooks';
import { useToast } from '../toast';

const EVENT_LABELS: Record<PaymentEventType, string> = {
  created: 'Payment link created',
  utr_submitted: 'Customer submitted a UTR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  expired: 'Expired',
  reconciled: 'Matched in bank statement',
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function RejectDialog({
  onSubmit,
  onClose,
}: {
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) {
      setError('Tell the customer why, e.g. "Amount not received".');
      return;
    }
    setBusy(true);
    try {
      await onSubmit(reason.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Reject this payment"
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Back
          </button>
          <button type="submit" form="reject-form" className="btn btn--danger" disabled={busy}>
            {busy ? 'Rejecting…' : 'Reject payment'}
          </button>
        </>
      }
    >
      <form id="reject-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="reject-reason">Reason</label>
          <textarea
            id="reject-reason"
            rows={3}
            maxLength={200}
            value={reason}
            data-autofocus
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'reject-error' : undefined}
          />
          {error && (
            <p id="reject-error" className="field__error" role="alert">
              {error}
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}

type Action = 'approve' | 'reject' | 'cancel';

export interface PaymentDrawerProps {
  id: string;
  onClose: () => void;
  /** Called with the updated payment after approve / reject / cancel. */
  onChanged: (payment: Payment) => void;
}

export function PaymentDrawer({ id, onClose, onChanged }: PaymentDrawerProps) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => client.getPayment(id), [id]);
  const [action, setAction] = useState<Action | null>(null);

  async function run(fn: () => Promise<Payment>, done: string) {
    const updated = await fn();
    onChanged(updated);
    toast(done);
    reload();
  }

  const p: PaymentWithEvents | null = data;
  const status = p ? effectiveStatus(p) : null;
  const canApprove = p && canTransition(p.status, 'approved');
  const canReject = p && canTransition(p.status, 'rejected');
  const canCancel = p && canTransition(p.status, 'cancelled');

  return (
    <>
      <Dialog
        title={p ? `Payment ${p.reference}` : 'Payment details'}
        variant="drawer"
        onClose={onClose}
      >
        {error && !p && <ErrorBanner message={error.message} onRetry={reload} />}
        {loading && !p && <Skeleton className="skeleton--form" />}
        {p && status && (
          <>
            <div className="drawer__summary">
              <p className="drawer__amount">{formatInr(p.amountPaise, { decimals: 'always' })}</p>
              <PaymentStatusBadge status={status} />
            </div>

            {(canApprove || canReject || canCancel) && (
              <div className="actions">
                {canApprove && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setAction('approve')}
                  >
                    Approve
                  </button>
                )}
                {canReject && (
                  <button
                    type="button"
                    className="btn btn--danger-outline"
                    onClick={() => setAction('reject')}
                  >
                    Reject
                  </button>
                )}
                {canCancel && (
                  <button type="button" className="btn" onClick={() => setAction('cancel')}>
                    Cancel payment
                  </button>
                )}
              </div>
            )}

            <dl className="details">
              <Row label="UTR">{p.utr && <code>{p.utr}</code>}</Row>
              <Row label="Payer name">{p.payerName}</Row>
              <Row label="Customer">{p.customerName}</Row>
              <Row label="Contact">{p.customerContact}</Row>
              <Row label="Note">{p.note}</Row>
              <Row label="Pays to">
                {p.payeeName} · <code>{p.payeeVpa}</code>
              </Row>
              <Row label="Rejection reason">{p.rejectReason}</Row>
              <Row label="Created">{formatDateTime(p.createdAt)}</Row>
              <Row label="UTR submitted">{p.submittedAt && formatDateTime(p.submittedAt)}</Row>
              <Row label="Decided">
                {p.decidedAt &&
                  `${formatDateTime(p.decidedAt)}${p.decidedBy ? ` by ${p.decidedBy}` : ''}`}
              </Row>
              <Row label="Expires">{p.expiresAt && formatDateTime(p.expiresAt)}</Row>
            </dl>

            <div className="actions">
              <CopyButton text={payerLink(p.slug)}>Copy payment link</CopyButton>
              <a
                className="btn btn--small"
                href={payerLink(p.slug)}
                target="_blank"
                rel="noreferrer"
              >
                Open payer page
              </a>
            </div>

            <h3 className="drawer__heading">Timeline</h3>
            <ol className="timeline">
              {p.events.map((e) => (
                <li key={e.id}>
                  <span className="timeline__dot" aria-hidden="true" />
                  <div>
                    <strong>{EVENT_LABELS[e.type] ?? e.type}</strong>
                    <p className="muted">
                      {formatDateTime(e.createdAt)} · {e.actor}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </Dialog>

      {p && action === 'approve' && (
        <ConfirmDialog
          title="Approve this payment?"
          confirmLabel="Approve"
          onClose={() => setAction(null)}
          onConfirm={() => run(() => client.approvePayment(p.id), 'Payment approved')}
        >
          Only approve after you have seen {formatInr(p.amountPaise, { decimals: 'always' })} arrive
          in your account
          {p.utr ? (
            <>
              {' '}
              (UTR <code>{p.utr}</code>)
            </>
          ) : null}
          . This cannot be undone.
        </ConfirmDialog>
      )}
      {p && action === 'cancel' && (
        <ConfirmDialog
          title="Cancel this payment?"
          confirmLabel="Cancel payment"
          danger
          onClose={() => setAction(null)}
          onConfirm={() => run(() => client.cancelPayment(p.id), 'Payment cancelled')}
        >
          The link will stop accepting payments. This cannot be undone.
        </ConfirmDialog>
      )}
      {p && action === 'reject' && (
        <RejectDialog
          onClose={() => setAction(null)}
          onSubmit={(reason) => run(() => client.rejectPayment(p.id, reason), 'Payment rejected')}
        />
      )}
    </>
  );
}
