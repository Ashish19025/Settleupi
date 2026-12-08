import type { StatementLine } from './statement';
import type { Payment } from './types';

/**
 * Matches payments the payer says they made (status `submitted`, with a UTR) against
 * credits on a bank statement. Pure function: it decides nothing on its own — the
 * server applies `matched` results as approvals only when the merchant asks it to.
 *
 * `approved` payments may be passed too. Their credits are listed under
 * `alreadyApproved` instead of `unmatchedCredits`, so uploading a statement whose
 * dates overlap an earlier one does not report money you already accounted for as
 * "money with no request".
 */

export type ReconcileOutcome =
  /** UTR found on a credit line with exactly the expected amount. Safe to approve. */
  | 'matched'
  /** UTR found, but the credited amount differs. Needs a human look. */
  | 'amount_mismatch'
  /** No credit line carries this UTR. The money may not have arrived (yet). */
  | 'not_found';

export interface ReconcileResult {
  paymentId: string;
  reference: string;
  utr: string;
  expectedPaise: number;
  outcome: ReconcileOutcome;
  /** The statement row that carried the UTR, when there was one. */
  line: StatementLine | null;
}

/** A credit line that belongs to a payment approved earlier. Informational only. */
export interface AlreadyApprovedCredit {
  paymentId: string;
  reference: string;
  utr: string;
  expectedPaise: number;
  line: StatementLine;
}

export interface ReconcileReport {
  results: ReconcileResult[];
  /** Credits whose UTR belongs to a payment that is already `approved`. */
  alreadyApproved: AlreadyApprovedCredit[];
  /** Credit lines that no payment claimed — money in with no matching request. */
  unmatchedCredits: StatementLine[];
  summary: {
    matched: number;
    amountMismatch: number;
    notFound: number;
    unmatchedCredits: number;
    alreadyApproved: number;
  };
}

type ReconcilablePayment = Pick<Payment, 'id' | 'reference' | 'utr' | 'amountPaise' | 'status'>;

export function reconcile(
  payments: ReconcilablePayment[],
  lines: StatementLine[],
): ReconcileReport {
  const credits = lines.filter((l) => l.creditPaise > 0);

  // A UTR seen on two different credit lines is suspicious; first line wins, which the
  // amount check then confirms or flags.
  const byUtr = new Map<string, StatementLine>();
  for (const line of credits) {
    for (const utr of line.utrCandidates) {
      if (!byUtr.has(utr)) byUtr.set(utr, line);
    }
  }

  const claimed = new Set<StatementLine>();
  const results: ReconcileResult[] = [];
  const alreadyApproved: AlreadyApprovedCredit[] = [];

  for (const payment of payments) {
    if (!payment.utr) continue;
    if (payment.status === 'approved') {
      const line = byUtr.get(payment.utr);
      if (line && !claimed.has(line)) {
        claimed.add(line);
        alreadyApproved.push({
          paymentId: payment.id,
          reference: payment.reference,
          utr: payment.utr,
          expectedPaise: payment.amountPaise,
          line,
        });
      }
      continue;
    }
    if (payment.status !== 'submitted') continue;
    const line = byUtr.get(payment.utr) ?? null;
    let outcome: ReconcileOutcome;
    if (!line) {
      outcome = 'not_found';
    } else {
      claimed.add(line);
      outcome = line.creditPaise === payment.amountPaise ? 'matched' : 'amount_mismatch';
    }
    results.push({
      paymentId: payment.id,
      reference: payment.reference,
      utr: payment.utr,
      expectedPaise: payment.amountPaise,
      outcome,
      line,
    });
  }

  const unmatchedCredits = credits.filter((l) => !claimed.has(l));
  return {
    results,
    alreadyApproved,
    unmatchedCredits,
    summary: {
      matched: results.filter((r) => r.outcome === 'matched').length,
      amountMismatch: results.filter((r) => r.outcome === 'amount_mismatch').length,
      notFound: results.filter((r) => r.outcome === 'not_found').length,
      unmatchedCredits: unmatchedCredits.length,
      alreadyApproved: alreadyApproved.length,
    },
  };
}
