import { describe, expect, it } from 'vitest';
import { parseCsv, parseStatementCsv, reconcile, type Payment } from '../src';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, embedded commas/newlines, CRLF and BOM', () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n\r\n1,2,3';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'line1\nline2'],
      ['1', '2', '3'],
    ]);
  });
});

// Shapes modelled on common Indian bank exports. Account numbers and names are made up.
const separateColumns = [
  'Statement of account,,,,,',
  'Account No: XXXXXXXX1234,,,,,',
  ',,,,,',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  '01/12/26,UPI-ASHA K-asha@okaxis-412345678901-STL7F3K2Q9MA,0000412345678901,01/12/26,,499.00,"10,499.00"',
  '01/12/26,UPI-RAVI-ravi@ybl-512345678901-PAYMENT,0000512345678901,01/12/26,,"1,250.50","11,749.50"',
  '02/12/26,ATM WDL,000000,02/12/26,"2,000.00",,"9,749.50"',
  '03/12/26,NEFT CR-SOMEONE-50100123456789,N123,03/12/26,,300.00,"10,049.50"',
  ',*** End of statement ***,,,,,',
].join('\n');

const amountAndType = [
  'Txn Date;Description;Amount;Cr/Dr;Balance',
  '2026-12-01;UPI/612345678901/Payment from Meera;799.00;CR;5,000.00',
  '2026-12-01;UPI/712345678901/Groceries;120.00;DR;4,880.00',
].join('\n');

describe('parseStatementCsv', () => {
  it('finds the header below a preamble and reads separate debit/credit columns', () => {
    const parsed = parseStatementCsv(separateColumns);
    expect(parsed.columns).toMatchObject({
      narration: 'Narration',
      credit: 'Deposit Amt.',
      debit: 'Withdrawal Amt.',
    });
    expect(parsed.lines).toHaveLength(4);
    expect(parsed.lines[0]).toMatchObject({
      row: 5,
      creditPaise: 49900,
      debitPaise: 0,
      utrCandidates: ['412345678901'],
    });
    expect(parsed.lines[1]).toMatchObject({ creditPaise: 125050 });
    expect(parsed.lines[2]).toMatchObject({ creditPaise: 0, debitPaise: 200000 });
    expect(parsed.lines[3]?.utrCandidates).toEqual([]);
  });

  it('reads a single amount column with a Cr/Dr type and semicolons', () => {
    const parsed = parseStatementCsv(amountAndType);
    expect(parsed.lines.map((l) => [l.creditPaise, l.debitPaise])).toEqual([
      [79900, 0],
      [0, 12000],
    ]);
    expect(parsed.lines[0]?.utrCandidates).toEqual(['612345678901']);
  });

  it('treats a negative signed amount as a debit', () => {
    const parsed = parseStatementCsv(
      'Date,Remarks,Amount\n1/1/26,UPI 812345678901,-50.00\n1/1/26,UPI 912345678901,75',
    );
    expect(parsed.lines.map((l) => [l.creditPaise, l.debitPaise])).toEqual([
      [0, 5000],
      [7500, 0],
    ]);
  });

  it('skips rows with unreadable amounts and reports them', () => {
    const parsed = parseStatementCsv('Narration,Credit\nUPI 412345678901,abc\nUPI 512345678901,10');
    expect(parsed.skipped).toEqual([{ row: 2, reason: 'Amount is not a number.' }]);
    expect(parsed.lines).toHaveLength(1);
  });

  it('explains when no header is found', () => {
    expect(() => parseStatementCsv('foo,bar\n1,2')).toThrow(/header row/);
    expect(() => parseStatementCsv('   ')).toThrow(/empty/);
  });
});

describe('reconcile', () => {
  const base = { status: 'submitted' as const };
  const payments: Array<Pick<Payment, 'id' | 'reference' | 'utr' | 'amountPaise' | 'status'>> = [
    { ...base, id: 'p1', reference: 'STL1', utr: '412345678901', amountPaise: 49900 },
    { ...base, id: 'p2', reference: 'STL2', utr: '512345678901', amountPaise: 125000 },
    { ...base, id: 'p3', reference: 'STL3', utr: '999988887777', amountPaise: 10000 },
    { id: 'p4', reference: 'STL4', utr: null, amountPaise: 300, status: 'created' },
  ];

  it('classifies matched, amount mismatch, not found and unmatched credits', () => {
    const { lines } = parseStatementCsv(separateColumns);
    const report = reconcile(payments, lines);
    expect(report.results.map((r) => [r.paymentId, r.outcome])).toEqual([
      ['p1', 'matched'],
      ['p2', 'amount_mismatch'],
      ['p3', 'not_found'],
    ]);
    expect(report.unmatchedCredits.map((l) => l.creditPaise)).toEqual([30000]);
    expect(report.alreadyApproved).toEqual([]);
    expect(report.summary).toEqual({
      matched: 1,
      amountMismatch: 1,
      notFound: 1,
      unmatchedCredits: 1,
      alreadyApproved: 0,
    });
  });

  it('lists credits of already-approved payments apart from unmatched credits', () => {
    const { lines } = parseStatementCsv(separateColumns);
    const approvedP1 = payments.map((p) =>
      p.id === 'p1' ? { ...p, status: 'approved' as const } : p,
    );
    const report = reconcile(approvedP1, lines);
    // p1 is no longer a claim to check, and its credit is not "money with no request".
    expect(report.results.map((r) => r.paymentId)).toEqual(['p2', 'p3']);
    expect(report.alreadyApproved.map((a) => [a.paymentId, a.line.creditPaise])).toEqual([
      ['p1', 49900],
    ]);
    expect(report.unmatchedCredits.map((l) => l.creditPaise)).toEqual([30000]);
    expect(report.summary.alreadyApproved).toBe(1);
  });

  it('ignores an approved payment whose UTR is not in the file', () => {
    const { lines } = parseStatementCsv(separateColumns);
    const report = reconcile(
      [{ id: 'old', reference: 'R', utr: '111122223333', amountPaise: 100, status: 'approved' }],
      lines,
    );
    expect(report.results).toEqual([]);
    expect(report.alreadyApproved).toEqual([]);
  });

  it('never matches a UTR found only on a debit line', () => {
    const { lines } = parseStatementCsv(amountAndType);
    const report = reconcile(
      [{ id: 'x', reference: 'R', utr: '712345678901', amountPaise: 12000, status: 'submitted' }],
      lines,
    );
    expect(report.results[0]?.outcome).toBe('not_found');
  });
});

describe('row numbers', () => {
  it('point at the physical line in the file, even after blank rows and quoted newlines', () => {
    const text = 'Narration,Credit\n\n"UPI 412345678901\nsecond line",10\n,,\nUPI 512345678901,x';
    const parsed = parseStatementCsv(text);
    expect(parsed.lines[0]?.row).toBe(3);
    expect(parsed.skipped).toEqual([{ row: 6, reason: 'Amount is not a number.' }]);
  });
});
