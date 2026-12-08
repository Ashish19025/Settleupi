import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  effectiveStatus,
  formatInr,
  isPaymentStatus,
  STATUS_LABELS,
  type Payment,
  type PaymentStatus,
} from '@settleupi/core';
import { PaymentStatusBadge } from '@settleupi/react';
import { client, errorMessage } from '../api';
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from '../components/ui';
import { formatDateTime } from '../format';
import { useDebounced } from '../hooks';
import { PaymentDrawer } from './PaymentDrawer';

const PAGE_SIZE = 20;
const TABS: Array<{ value: PaymentStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'submitted', label: STATUS_LABELS.submitted },
  { value: 'created', label: STATUS_LABELS.created },
  { value: 'approved', label: STATUS_LABELS.approved },
  { value: 'rejected', label: STATUS_LABELS.rejected },
  { value: 'cancelled', label: STATUS_LABELS.cancelled },
  { value: 'expired', label: STATUS_LABELS.expired },
];

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const status: PaymentStatus | 'all' = isPaymentStatus(statusParam) ? statusParam : 'all';
  const openId = params.get('open');

  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [items, setItems] = useState<Payment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    client
      .listPayments({
        status: status === 'all' ? undefined : status,
        q: q || undefined,
        limit: PAGE_SIZE,
      })
      .then(
        (page) => {
          if (cancelled) return;
          setItems(page.items);
          setCursor(page.nextCursor);
        },
        (err: unknown) => !cancelled && setError(errorMessage(err)),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [status, q, attempt]);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await client.listPayments({
        status: status === 'all' ? undefined : status,
        q: q || undefined,
        limit: PAGE_SIZE,
        cursor,
      });
      setItems((list) => [...list, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  const setStatus = (value: PaymentStatus | 'all') =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value === 'all') next.delete('status');
      else next.set('status', value);
      return next;
    });

  const openDrawer = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id) next.set('open', id);
      else next.delete('open');
      return next;
    });

  const onChanged = useCallback(
    (updated: Payment) =>
      setItems((list) =>
        list
          .map((p) => (p.id === updated.id ? updated : p))
          // Keep the current tab honest: a payment that no longer has this status leaves it.
          .filter((p) => status === 'all' || p.status === status),
      ),
    [status],
  );

  return (
    <>
      <PageHeader
        title="Payments"
        actions={
          <Link to="/payments/new" className="btn btn--primary">
            New payment
          </Link>
        }
      />

      <div className="toolbar">
        <div role="tablist" aria-label="Filter by status" className="tabs">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={status === t.value}
              className={`tab${status === t.value ? ' tab--active' : ''}`}
              onClick={() => setStatus(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="search">
          <label htmlFor="search" className="sr-only">
            Search payments
          </label>
          <input
            id="search"
            type="search"
            placeholder="Search reference, UTR, name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />}

      <div className="card table-card">
        {loading && items.length === 0 ? (
          <div className="table-skeleton">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="skeleton--row" />
            ))}
          </div>
        ) : items.length === 0 && !error ? (
          <EmptyState
            title={q || status !== 'all' ? 'No payments match' : 'No payments yet'}
            action={
              !q && status === 'all' ? (
                <Link to="/payments/new" className="btn btn--primary">
                  Create your first payment
                </Link>
              ) : undefined
            }
          >
            {q || status !== 'all'
              ? 'Try a different filter or search.'
              : 'Payment links you create will appear here.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Payments</caption>
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col">Customer</th>
                  <th scope="col" className="num">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id} className="row-click" onClick={() => openDrawer(p.id)}>
                    <th scope="row">
                      <button
                        type="button"
                        className="link-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer(p.id);
                        }}
                      >
                        {p.reference}
                      </button>
                    </th>
                    <td>
                      {p.customerName ?? <span className="muted">—</span>}
                      {p.note && <span className="muted table__note">{p.note}</span>}
                    </td>
                    <td className="num">{formatInr(p.amountPaise)}</td>
                    <td>
                      <PaymentStatusBadge status={effectiveStatus(p)} />
                    </td>
                    <td className="muted">{formatDateTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {cursor && (
          <div className="table-footer">
            <button type="button" className="btn" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </div>

      {openId && (
        <PaymentDrawer id={openId} onClose={() => openDrawer(null)} onChanged={onChanged} />
      )}
    </>
  );
}
