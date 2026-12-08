import { SettleUpiError } from './errors';
import { toPaise } from './money';
import { extractUtrCandidates, isValidUtr, normalizeUtr } from './utr';

/**
 * Bank-statement CSV parsing. Every Indian bank exports a different layout, so instead
 * of one parser per bank this finds the header row and recognises columns by name.
 * See docs/statement-formats.md for the aliases and how to add a bank.
 */

export interface StatementLine {
  /** 1-based row number in the file, for error messages. */
  row: number;
  date: string | null;
  narration: string;
  /** Money in, in paise. 0 for debit-only rows. */
  creditPaise: number;
  debitPaise: number;
  /** A UTR column if the bank has one, plus 12-digit numbers found in the narration. */
  utrCandidates: string[];
}

export interface ParsedStatement {
  lines: StatementLine[];
  /** Which file column was used for each field, so the UI can show what was detected. */
  columns: Partial<Record<StatementField, string>>;
  /** Rows that looked like data but could not be read, with the reason. */
  skipped: Array<{ row: number; reason: string }>;
}

type StatementField = 'date' | 'narration' | 'credit' | 'debit' | 'amount' | 'type' | 'utr';

const ALIASES: Record<StatementField, string[]> = {
  date: ['date', 'txn date', 'transaction date', 'value date', 'tran date', 'posting date'],
  narration: [
    'narration',
    'description',
    'particulars',
    'remarks',
    'details',
    'transaction details',
    'transaction remarks',
  ],
  credit: [
    'credit',
    'credit amount',
    'deposit',
    'deposits',
    'deposit amt',
    'deposit amount',
    'cr',
    'cr amount',
    'amount credited',
  ],
  debit: [
    'debit',
    'debit amount',
    'withdrawal',
    'withdrawals',
    'withdrawal amt',
    'withdrawal amount',
    'dr',
    'dr amount',
    'amount debited',
  ],
  amount: ['amount', 'txn amount', 'transaction amount', 'amount (inr)', 'amount(inr)'],
  type: ['type', 'cr/dr', 'dr/cr', 'txn type', 'transaction type', 'debit/credit'],
  utr: [
    'utr',
    'utr no',
    'utr number',
    'rrn',
    'ref no',
    'reference no',
    'chq/ref no',
    'chq / ref no',
    'ref no./cheque no.',
    'upi ref no',
    'reference',
  ],
};

function normalizeHeader(cell: string): string {
  return cell
    .toLowerCase()
    .replace(/[ \s]+/g, ' ')
    .replace(/\.+$/, '')
    .replace(/\s*\.\s*/g, '.')
    .trim();
}

function headerKey(cell: string): string {
  // "Withdrawal Amt." / "Withdrawal Amt" / "WITHDRAWAL  AMT" all compare equal.
  return normalizeHeader(cell).replace(/\./g, '').replace(/\s+/g, ' ');
}

interface CsvRecord {
  cells: string[];
  /** 1-based physical line the record starts on (quoted newlines count). */
  line: number;
}

function parseCsvRecords(text: string, delimiter: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      records.push({ cells: row, line: recordLine });
      row = [];
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      line += 1;
      recordLine = line;
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    records.push({ cells: row, line: recordLine });
  }
  // Blank lines and rows of bare delimiters (",,,,") carry nothing.
  return records.filter((r) => r.cells.some((cell) => cell.trim() !== ''));
}

/**
 * RFC 4180 CSV parser: quoted fields, "" escapes, delimiters and newlines inside quotes,
 * CRLF or LF line endings, and a leading byte-order mark. Blank rows are dropped.
 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  return parseCsvRecords(text, delimiter).map((r) => r.cells);
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 30).join('\n');
  const counts = [',', ';', '\t', '|'].map((d) => ({ d, n: sample.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0] && counts[0].n > 0 ? counts[0].d : ',';
}

function findColumns(header: string[]): Partial<Record<StatementField, number>> {
  const keys = header.map(headerKey);
  const found: Partial<Record<StatementField, number>> = {};
  const used = new Set<number>();
  // Exact matches first, so "Amount" doesn't steal the column meant for "Credit Amount".
  for (const field of Object.keys(ALIASES) as StatementField[]) {
    const aliases = ALIASES[field].map(headerKey);
    const index = keys.findIndex((k, i) => !used.has(i) && aliases.includes(k));
    if (index !== -1) {
      found[field] = index;
      used.add(index);
    }
  }
  return found;
}

function isHeaderRow(cols: Partial<Record<StatementField, number>>): boolean {
  return cols.narration !== undefined && (cols.credit !== undefined || cols.amount !== undefined);
}

function readMoney(cell: string | undefined): number {
  if (cell === undefined) return 0;
  const cleaned = cell
    .trim()
    .replace(/^₹/, '')
    .replace(/,/g, '')
    .replace(/\s*(cr|dr)$/i, '');
  if (cleaned === '' || cleaned === '-' || /^0+(\.0+)?$/.test(cleaned)) return 0;
  return toPaise(cleaned);
}

/**
 * Turns a bank-statement CSV into credit/debit lines.
 *
 * @throws SettleUpiError VALIDATION_ERROR when no header row with a description column and
 *   a money column is found in the first 30 rows.
 */
export function parseStatementCsv(text: string): ParsedStatement {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new SettleUpiError('VALIDATION_ERROR', 'The statement file is empty.');
  }
  const records = parseCsvRecords(text, detectDelimiter(text));
  const rows = records.map((r) => r.cells);

  let headerIndex = -1;
  let cols: Partial<Record<StatementField, number>> = {};
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    const candidate = findColumns(rows[i] ?? []);
    if (isHeaderRow(candidate)) {
      headerIndex = i;
      cols = candidate;
      break;
    }
  }
  if (headerIndex === -1) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      'Could not find the header row. The file needs a description/narration column and a credit (or amount) column.',
    );
  }

  const header = rows[headerIndex] ?? [];
  const columns: ParsedStatement['columns'] = {};
  for (const [field, index] of Object.entries(cols) as Array<[StatementField, number]>) {
    columns[field] = (header[index] ?? '').trim();
  }

  const lines: StatementLine[] = [];
  const skipped: ParsedStatement['skipped'] = [];

  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const cells = rows[i] ?? [];
    const rowNumber = records[i]?.line ?? i + 1;
    const narration = (cols.narration !== undefined ? cells[cols.narration] : '')?.trim() ?? '';
    // Footer rows ("Opening balance", "*** End of statement ***") have no narration and no money.
    let creditPaise = 0;
    let debitPaise = 0;
    try {
      if (cols.credit !== undefined || cols.debit !== undefined) {
        creditPaise = readMoney(cols.credit !== undefined ? cells[cols.credit] : undefined);
        debitPaise = readMoney(cols.debit !== undefined ? cells[cols.debit] : undefined);
      } else if (cols.amount !== undefined) {
        const rawAmount = cells[cols.amount] ?? '';
        const amount = readMoney(rawAmount.replace(/^-/, ''));
        const typeCell =
          cols.type !== undefined ? (cells[cols.type] ?? '').trim().toLowerCase() : '';
        const isDebit =
          typeCell.startsWith('d') ||
          /dr$/i.test(rawAmount.trim()) ||
          rawAmount.trim().startsWith('-');
        if (isDebit) debitPaise = amount;
        else creditPaise = amount;
      }
    } catch {
      skipped.push({ row: rowNumber, reason: 'Amount is not a number.' });
      continue;
    }
    if (!narration && creditPaise === 0 && debitPaise === 0) continue;
    if (creditPaise === 0 && debitPaise === 0) {
      skipped.push({ row: rowNumber, reason: 'No credit or debit amount.' });
      continue;
    }

    const candidates = new Set<string>();
    if (cols.utr !== undefined) {
      const utrCell = normalizeUtr((cells[cols.utr] ?? '').trim());
      if (isValidUtr(utrCell)) candidates.add(utrCell);
      for (const c of extractUtrCandidates(cells[cols.utr] ?? '')) candidates.add(c);
    }
    for (const c of extractUtrCandidates(narration)) candidates.add(c);

    lines.push({
      row: rowNumber,
      date: cols.date !== undefined ? (cells[cols.date] ?? '').trim() || null : null,
      narration,
      creditPaise,
      debitPaise,
      utrCandidates: [...candidates],
    });
  }

  return { lines, columns, skipped };
}
