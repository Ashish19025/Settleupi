import { UpiCollect } from '@settleupi/server';
import type { UpiStore } from '@settleupi/server';
import { SettleUpiError } from '@settleupi/core';
import type { Payee } from '@settleupi/core';

/**
 * Obviously fake demo data: made-up names, example UPI IDs, UTRs from a fixed formula.
 * Nothing here corresponds to a real person or account.
 */
export const DEMO_PAYEE: Payee = { vpa: 'asha.stores@okaxis', name: 'Asha Stores (demo)' };

const DAY = 86_400_000;
const HOUR = 3_600_000;

const utrFor = (n: number): string => String(526_100_000_000 + n * 104_729);

interface DemoRow {
  customer: string;
  rupees: number;
  note: string;
  daysAgo: number;
  state: 'approved' | 'submitted' | 'created' | 'rejected' | 'cancelled' | 'expired';
  /** What the demo bank statement shows for this payment. */
  statement?: 'exact' | 'short' | 'none';
}

const ROWS: DemoRow[] = [
  { customer: 'Rahul Verma', rupees: 1499, note: 'Annual plan', daysAgo: 6, state: 'approved' },
  { customer: 'Priya Nair', rupees: 349, note: 'Stationery order', daysAgo: 5, state: 'approved' },
  { customer: 'Arjun Mehta', rupees: 2500, note: 'Workshop seat', daysAgo: 4, state: 'approved' },
  { customer: 'Sneha Iyer', rupees: 799, note: 'Tailoring advance', daysAgo: 3, state: 'approved' },
  {
    customer: 'Vikram Singh',
    rupees: 1200,
    note: 'Monthly tiffin',
    daysAgo: 2,
    state: 'submitted',
    statement: 'exact',
  },
  {
    customer: 'Meera Joshi',
    rupees: 650,
    note: 'Tuition fee',
    daysAgo: 2,
    state: 'submitted',
    statement: 'exact',
  },
  {
    customer: 'Karan Malhotra',
    rupees: 999,
    note: 'Gym pass',
    daysAgo: 1,
    state: 'submitted',
    statement: 'short',
  },
  {
    customer: 'Ananya Das',
    rupees: 450,
    note: 'Book club',
    daysAgo: 1,
    state: 'submitted',
    statement: 'none',
  },
  { customer: 'Imran Sheikh', rupees: 1850, note: 'Repair deposit', daysAgo: 0, state: 'created' },
  { customer: 'Divya Reddy', rupees: 275, note: 'Sample box', daysAgo: 0, state: 'created' },
  {
    customer: 'Sanjay Gupta',
    rupees: 3200,
    note: 'Catering advance',
    daysAgo: 3,
    state: 'rejected',
  },
  { customer: 'Neha Kapoor', rupees: 520, note: 'Duplicate link', daysAgo: 2, state: 'cancelled' },
  { customer: 'Rohit Patil', rupees: 600, note: 'Late fee', daysAgo: 4, state: 'expired' },
];

export interface DemoResult {
  created: number;
  /** A bank statement CSV that reconciles some of the submitted demo payments. */
  csv: string;
}

function ddmmyyyy(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/**
 * Fills a store with ~13 payments in every state, spread over the last week so the
 * dashboard chart has data, and returns a matching sample statement.
 *
 * It runs through `UpiCollect` with a controllable clock, so every rule (events, UTR
 * uniqueness, transitions) applies exactly as in production.
 */
export async function seedDemoData(
  store: UpiStore,
  realNow: Date = new Date(),
): Promise<DemoResult> {
  // Seeding twice would collide on the fixed UTRs halfway through; refuse up front instead.
  if ((await store.list({ q: ROWS[0]!.customer, limit: 1 })).length > 0) {
    throw new SettleUpiError('CONFLICT', 'Demo data is already present.');
  }

  let clock = realNow;
  const collect = new UpiCollect({
    store,
    payee: DEMO_PAYEE,
    now: () => clock,
  });
  const at = (daysAgo: number, hoursOffset: number): Date =>
    new Date(realNow.getTime() - daysAgo * DAY + hoursOffset * HOUR);

  const statementLines: string[] = [];
  let n = 0;
  for (const row of ROWS) {
    n += 1;
    const utr = utrFor(n);
    const amountPaise = row.rupees * 100;

    clock = at(row.daysAgo, -6);
    const payment = await collect.createPayment(
      {
        amountPaise,
        note: row.note,
        customerName: row.customer,
        customerContact: `demo${n}@example.com`,
        expiresInMinutes: row.state === 'expired' ? 60 : 0,
        metadata: { demo: true },
      },
      'admin',
    );

    if (row.state === 'created' || row.state === 'expired') continue;
    if (row.state === 'cancelled') {
      clock = at(row.daysAgo, -5);
      await collect.cancel(payment.id, 'admin');
      continue;
    }

    clock = at(row.daysAgo, -5);
    await collect.submitUtr(payment.slug, { utr, payerName: row.customer });
    clock = at(row.daysAgo, -4);
    if (row.state === 'approved') await collect.approve(payment.id, 'admin');
    if (row.state === 'rejected')
      await collect.reject(payment.id, 'UTR not found in bank statement', 'admin');

    if (row.statement) {
      const credit =
        row.statement === 'short' ? (row.rupees - 9).toFixed(2) : row.rupees.toFixed(2);
      if (row.statement !== 'none') {
        const name = row.customer.toUpperCase();
        statementLines.push(
          `${ddmmyyyy(at(row.daysAgo, -5))},UPI/CR/${utr}/${name}/${payment.reference},,${credit}`,
        );
      }
    }
  }

  // Back to "now": the 60-minute link made four days ago is long overdue.
  clock = realNow;
  await collect.expireStale();

  const lines = [
    'Date,Narration,Debit,Credit',
    ...statementLines,
    // A credit nobody has claimed yet, and ordinary non-UPI noise.
    `${ddmmyyyy(at(1, 0))},UPI/CR/526999999917/UNKNOWN PAYER/no reference,,300.00`,
    `${ddmmyyyy(at(2, 0))},NEFT DR RENT DEMO LANDLORD,12000.00,`,
    `${ddmmyyyy(at(1, 0))},ELECTRICITY BILL DEMO BOARD,1840.00,`,
  ];
  return { created: ROWS.length, csv: `${lines.join('\n')}\n` };
}
