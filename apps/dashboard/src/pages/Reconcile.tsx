import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  formatInr,
  type ReconcileResponse,
  type ReconcileResult,
  type StatementLine,
} from '@settleupi/core';
import { client, errorMessage } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorBanner, PageHeader } from '../components/ui';
import { useToast } from '../toast';

// Same cap the server puts on the CSV (2 MB). The request body may grow past that from JSON
// escaping; the server and nginx accept 3 MB for exactly that reason.
const MAX_BYTES = 2 * 1024 * 1024;

function Section({
  title,
  count,
  tone,
  hint,
  children,
}: {
  title: string;
  count: number;
  tone: string;
  hint: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="card recon-section" aria-label={title}>
      <div className="card__head">
        <h2>
          {title} <span className={`count count--${tone}`}>{count}</span>
        </h2>
      </div>
      <p className="muted">{hint}</p>
      {children}
    </section>
  );
}

type ResultRow = Pick<
  ReconcileResult,
  'paymentId' | 'reference' | 'utr' | 'expectedPaise' | 'line'
>;

function ResultTable({ rows, showCredited }: { rows: ResultRow[]; showCredited?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Reference</th>
            <th scope="col">UTR</th>
            <th scope="col" className="num">
              Expected
            </th>
            {showCredited && (
              <th scope="col" className="num">
                Credited
              </th>
            )}
            <th scope="col">Statement narration</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.paymentId}>
              <th scope="row">{r.reference}</th>
              <td>
                <code>{r.utr}</code>
              </td>
              <td className="num">{formatInr(r.expectedPaise)}</td>
              {showCredited && (
                <td className="num">{r.line ? formatInr(r.line.creditPaise) : '—'}</td>
              )}
              <td className="muted">{r.line?.narration ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CreditsTable({ lines }: { lines: StatementLine[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Row</th>
            <th scope="col">Date</th>
            <th scope="col" className="num">
              Credit
            </th>
            <th scope="col">Narration</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.row}>
              <th scope="row">{l.row}</th>
              <td>{l.date ?? '—'}</td>
              <td className="num">{formatInr(l.creditPaise)}</td>
              <td className="muted">{l.narration}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReconcilePage() {
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [report, setReport] = useState<ReconcileResponse | null>(null);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function loadFile(file: File) {
    if (file.size > MAX_BYTES) {
      setError('That file is larger than 2 MB. Export a shorter date range and try again.');
      return;
    }
    try {
      setCsv(await file.text());
      setFileName(file.name);
      setReport(null);
      setAppliedCount(null);
      setError(null);
    } catch {
      setError('Could not read that file.');
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void loadFile(file);
  }

  async function preview() {
    if (!csv.trim()) {
      setError('Choose a CSV file or paste its contents first.');
      return;
    }
    setBusy(true);
    setError(null);
    setAppliedCount(null);
    try {
      setReport(await client.reconcile({ csv }));
    } catch (err) {
      setReport(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    const result = await client.reconcile({ csv, apply: true });
    setReport(result);
    setAppliedCount(result.applied.length);
    toast(`Approved ${result.applied.length} payment${result.applied.length === 1 ? '' : 's'}`);
  }

  const results = report?.results ?? [];
  const matched = results.filter((r) => r.outcome === 'matched');
  const mismatched = results.filter((r) => r.outcome === 'amount_mismatch');
  const notFound = results.filter((r) => r.outcome === 'not_found');
  const columns = report ? Object.entries(report.columns) : [];

  return (
    <>
      <PageHeader
        title="Reconcile"
        subtitle="Upload your bank statement and approve every payment whose UTR shows up with the right amount."
      />

      <section className="card form-card">
        <div
          className={`dropzone${dragging ? ' dropzone--active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <p>
            <strong>Drop your statement CSV here</strong>
          </p>
          <p className="muted">{fileName ? `Loaded: ${fileName}` : 'or'}</p>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Choose file
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            aria-label="Statement CSV file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void loadFile(file);
            }}
          />
        </div>

        <div className="field">
          <label htmlFor="csv-text">Or paste the CSV</label>
          <textarea
            id="csv-text"
            rows={5}
            spellCheck={false}
            className="mono"
            value={csv}
            placeholder={'Date,Narration,Credit\n08/12/2026,UPI/412345678901/Asha,499.50'}
            onChange={(e) => {
              setCsv(e.target.value);
              setFileName(null);
              setReport(null);
            }}
          />
        </div>
        <p className="privacy">
          Your statement is sent only to your own SettleUPI server, never to a third party, and it
          is not stored. Only payments waiting for verification can be approved; ones you already
          approved are listed separately.
        </p>
        {error && <ErrorBanner message={error} />}
        <div>
          <button type="button" className="btn btn--primary" onClick={preview} disabled={busy}>
            {busy ? 'Reading…' : 'Preview'}
          </button>
        </div>
      </section>

      {report && (
        <div className="recon" aria-live="polite">
          {appliedCount !== null && (
            <div className="banner banner--success" role="status">
              Approved {appliedCount} payment{appliedCount === 1 ? '' : 's'}.
            </div>
          )}
          <div className="kpis">
            <div className="card kpi kpi--success">
              <p className="kpi__label">Matched</p>
              <p className="kpi__value">{report.summary.matched}</p>
            </div>
            <div className="card kpi kpi--warning">
              <p className="kpi__label">Amount mismatch</p>
              <p className="kpi__value">{report.summary.amountMismatch}</p>
            </div>
            <div className="card kpi">
              <p className="kpi__label">Not found</p>
              <p className="kpi__value">{report.summary.notFound}</p>
            </div>
            <div className="card kpi">
              <p className="kpi__label">Unmatched credits</p>
              <p className="kpi__value">{report.summary.unmatchedCredits}</p>
            </div>
          </div>

          {columns.length > 0 && (
            <p className="muted columns">
              Detected columns:{' '}
              {columns.map(([field, name]) => (
                <span key={field} className="chip">
                  {field} = {name}
                </span>
              ))}
            </p>
          )}

          <Section
            title="Matched"
            count={matched.length}
            tone="success"
            hint="UTR found on a credit with exactly the expected amount. Safe to approve."
          >
            <ResultTable rows={matched} />
            {appliedCount === null && (
              <div className="section-actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setConfirming(true)}
                >
                  Approve {matched.length} matched
                </button>
              </div>
            )}
          </Section>
          <Section
            title="Amount mismatch"
            count={mismatched.length}
            tone="warning"
            hint="The UTR is in your statement but the amount differs. Check these by hand; they are never approved automatically."
          >
            <ResultTable rows={mismatched} showCredited />
          </Section>
          <Section
            title="Not found"
            count={notFound.length}
            tone="muted"
            hint="No credit with this UTR in the file. The money may not have arrived yet, or the statement does not cover that date."
          >
            <ResultTable rows={notFound} />
          </Section>
          <Section
            title="Already approved"
            count={report.alreadyApproved.length}
            tone="muted"
            hint="Credits for payments you approved earlier, for example when this statement overlaps one you uploaded before. Nothing to do."
          >
            <ResultTable rows={report.alreadyApproved} />
          </Section>
          <Section
            title="Unmatched credits"
            count={report.unmatchedCredits.length}
            tone="info"
            hint="Money that arrived but no payment is waiting for. Could be a customer who has not submitted the UTR yet."
          >
            <CreditsTable lines={report.unmatchedCredits} />
          </Section>
          <Section
            title="Skipped rows"
            count={report.skipped.length}
            tone="muted"
            hint="Rows that looked like data but could not be read."
          >
            <ul className="list">
              {report.skipped.map((s) => (
                <li key={s.row} className="list__row">
                  Row {s.row}: <span className="muted">{s.reason}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          title={`Approve ${matched.length} payment${matched.length === 1 ? '' : 's'}?`}
          confirmLabel={`Approve ${matched.length}`}
          onClose={() => setConfirming(false)}
          onConfirm={apply}
        >
          Each of these UTRs was found in your statement with the exact amount. Approving marks the
          payments as paid and cannot be undone.
        </ConfirmDialog>
      )}
    </>
  );
}
