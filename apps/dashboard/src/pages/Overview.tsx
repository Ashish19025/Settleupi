import { Link } from 'react-router-dom';
import { formatInr, type Stats } from '@settleupi/core';
import { PaymentStatusBadge } from '@settleupi/react';
import { client } from '../api';
import { ErrorBanner, EmptyState, PageHeader, Skeleton } from '../components/ui';
import { formatDateTime, formatDay } from '../format';
import { useAsync } from '../hooks';

function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className={`card kpi${tone ? ` kpi--${tone}` : ''}`}>
      <p className="kpi__label">{label}</p>
      <p className="kpi__value">{value}</p>
      {hint && <p className="kpi__hint">{hint}</p>}
    </div>
  );
}

function WeekChart({ days }: { days: Stats['last7Days'] }) {
  const max = Math.max(1, ...days.map((d) => d.paise));
  const total = days.reduce((sum, d) => sum + d.paise, 0);
  const W = 560;
  const H = 180;
  const slot = W / Math.max(1, days.length);
  return (
    <figure className="chart">
      <figcaption className="chart__caption">
        <span>Approved, last 7 days</span>
        <strong>{formatInr(total)}</strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + 24}`}
        role="img"
        aria-label={`Approved payments per day, ${formatInr(total)} in total`}
      >
        {days.map((d, i) => {
          const h = d.paise === 0 ? 3 : Math.max(6, (d.paise / max) * (H - 24));
          const x = i * slot + slot * 0.2;
          const w = slot * 0.6;
          return (
            <g key={d.date}>
              <title>{`${formatDay(d.date)}: ${formatInr(d.paise)}`}</title>
              <rect
                x={x}
                y={H - h}
                width={w}
                height={h}
                rx="6"
                className={d.paise === 0 ? 'bar bar--empty' : 'bar'}
              />
              <text x={x + w / 2} y={H + 16} textAnchor="middle" className="chart__label">
                {formatDay(d.date)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Attention() {
  const { data, error, loading, reload } = useAsync(
    () => client.listPayments({ status: 'submitted', limit: 5 }),
    [],
  );
  return (
    <section className="card" aria-labelledby="attention-title">
      <div className="card__head">
        <h2 id="attention-title">Needs your attention</h2>
        <Link to="/payments?status=submitted">View all</Link>
      </div>
      {error && <ErrorBanner message={error.message} onRetry={reload} />}
      {loading && !data && <Skeleton className="skeleton--rows" />}
      {data && data.items.length === 0 && (
        <EmptyState title="Nothing to verify">
          When a customer submits a UTR it will show up here.
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <ul className="list">
          {data.items.map((p) => (
            <li key={p.id}>
              <Link to={`/payments?open=${encodeURIComponent(p.id)}`} className="list__row">
                {/* Name, reference and time each on their own line, so a narrow card never splits them mid-way. */}
                <span className="list__main">
                  <strong>{p.customerName ?? p.reference}</strong>
                  <span className="list__meta muted">
                    <span>{p.reference}</span>
                    <span>{formatDateTime(p.submittedAt)}</span>
                  </span>
                </span>
                <span className="list__end">
                  <strong>{formatInr(p.amountPaise)}</strong>
                  <PaymentStatusBadge status={p.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function OverviewPage() {
  const { data: stats, error, loading, reload } = useAsync(() => client.getStats(), []);
  const today = stats?.last7Days[stats.last7Days.length - 1]?.paise ?? 0;

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Money lands in your UPI account; this is where you confirm it."
        actions={
          <Link to="/payments/new" className="btn btn--primary">
            New payment
          </Link>
        }
      />
      {error && <ErrorBanner message={error.message} onRetry={reload} />}
      <div className="kpis">
        {loading && !stats ? (
          <>
            <Skeleton className="skeleton--kpi" />
            <Skeleton className="skeleton--kpi" />
            <Skeleton className="skeleton--kpi" />
          </>
        ) : stats ? (
          <>
            <Kpi
              label="Approved total"
              value={formatInr(stats.approvedPaise)}
              hint={`${stats.counts.approved} paid`}
              tone="success"
            />
            <Kpi
              label="Awaiting verification"
              value={String(stats.counts.submitted)}
              hint={`${formatInr(stats.pendingVerificationPaise)} to confirm`}
              tone="warning"
            />
            <Kpi label="Today" value={formatInr(today)} hint="approved today" />
          </>
        ) : null}
      </div>
      <div className="grid-2">
        <section className="card" aria-label="Weekly chart">
          {stats ? <WeekChart days={stats.last7Days} /> : <Skeleton className="skeleton--chart" />}
        </section>
        <Attention />
      </div>
    </>
  );
}
