import { SettleUpiError } from './errors';
import { assertAmountPaise, paiseToAmountString, toPaise } from './money';
import { assertVpa } from './vpa';

export interface UpiUriParams {
  /** Where the money goes, e.g. `myshop@okaxis`. */
  payeeVpa: string;
  /** Name the payer's app shows. Keep it the same as the name on the bank account. */
  payeeName: string;
  /** Leave out to let the payer type the amount. */
  amountPaise?: number | null;
  /** Shown to the payer and often copied into the bank narration. Max 80 characters. */
  note?: string | null;
  /**
   * Merchant transaction reference (`tr`). Only sent together with `merchantCode`:
   * UPI apps treat `tr` as a merchant field and may decline it on a personal UPI ID.
   */
  reference?: string | null;
  /** 4-digit merchant category code (`mc`) from your PSP. Only for registered merchant IDs. */
  merchantCode?: string | null;
}

const MAX_NAME = 50;
const MAX_NOTE = 80;

/**
 * Keeps text to characters every UPI app accepts. Several apps decline a link
 * ("declined for security reasons") when `pn`/`tn` contain emoji or unusual symbols.
 */
export function sanitizeUpiText(text: string, maxLength: number): string {
  return text
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 .,&()/_#@-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();
}

/**
 * Builds a `upi://pay` link (NPCI "UPI Linking Specification").
 *
 * Kept deliberately minimal — `pa`, `pn`, `am`, `cu`, `tn` — because extra fields on a
 * personal UPI ID are a common reason apps decline the payment. `mc`/`tr` are added
 * only when you pass a merchant category code.
 */
export function buildUpiUri(params: UpiUriParams): string {
  const pa = assertVpa(params.payeeVpa);
  const pn = sanitizeUpiText(params.payeeName ?? '', MAX_NAME);
  if (!pn) {
    throw new SettleUpiError('VALIDATION_ERROR', 'Payee name is required for a UPI link.');
  }

  const parts: Array<[string, string]> = [
    ['pa', pa],
    ['pn', pn],
  ];

  if (params.merchantCode) {
    if (!/^\d{4}$/.test(params.merchantCode)) {
      throw new SettleUpiError('VALIDATION_ERROR', 'Merchant category code must be 4 digits.');
    }
    parts.push(['mc', params.merchantCode]);
    if (params.reference) parts.push(['tr', sanitizeUpiText(params.reference, 35)]);
  }

  if (params.amountPaise !== undefined && params.amountPaise !== null) {
    assertAmountPaise(params.amountPaise);
    parts.push(['am', paiseToAmountString(params.amountPaise)]);
  }
  parts.push(['cu', 'INR']);

  const note = params.note ? sanitizeUpiText(params.note, MAX_NOTE) : '';
  if (note) parts.push(['tn', note]);

  return `upi://pay?${parts.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export interface ParsedUpiUri {
  payeeVpa: string;
  payeeName: string | null;
  amountPaise: number | null;
  currency: string | null;
  note: string | null;
  reference: string | null;
  merchantCode: string | null;
}

/** Reads a `upi://pay?...` link back into fields — handy for tests and QR scanners. */
export function parseUpiUri(uri: string): ParsedUpiUri {
  const match = /^upi:\/\/pay\?(.*)$/i.exec(uri.trim());
  if (!match) throw new SettleUpiError('VALIDATION_ERROR', 'Not a upi://pay link.');
  const fields = new Map<string, string>();
  for (const pair of (match[1] ?? '').split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = (eq === -1 ? pair : pair.slice(0, eq)).toLowerCase();
    const raw = eq === -1 ? '' : pair.slice(eq + 1);
    let value: string;
    try {
      value = decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      throw new SettleUpiError('VALIDATION_ERROR', `Field "${key}" is not valid URL encoding.`);
    }
    fields.set(key, value);
  }
  const pa = fields.get('pa');
  if (!pa) throw new SettleUpiError('VALIDATION_ERROR', 'UPI link has no payee (pa).');
  const am = fields.get('am');
  return {
    payeeVpa: assertVpa(pa),
    payeeName: fields.get('pn') ?? null,
    amountPaise: am ? toPaise(am) : null,
    currency: fields.get('cu') ?? null,
    note: fields.get('tn') ?? null,
    reference: fields.get('tr') ?? null,
    merchantCode: fields.get('mc') ?? null,
  };
}

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm';

export interface UpiAppInfo {
  id: UpiAppId;
  name: string;
  /** Replaces `upi://pay` to open this app directly (needed on iOS, which has no chooser). */
  scheme: string;
  androidPackage: string;
}

/**
 * Community-maintained list of app-specific schemes. Apps change these without notice —
 * see docs/upi-app-compatibility.md and send a pull request when one breaks.
 */
export const UPI_APPS: readonly UpiAppInfo[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    scheme: 'tez://upi/pay',
    androidPackage: 'com.google.android.apps.nbu.paisa.user',
  },
  { id: 'phonepe', name: 'PhonePe', scheme: 'phonepe://pay', androidPackage: 'com.phonepe.app' },
  { id: 'paytm', name: 'Paytm', scheme: 'paytmmp://pay', androidPackage: 'net.one97.paytm' },
];

/** Same link, opened in one specific app: `upi://pay?…` → `phonepe://pay?…`. */
export function buildAppUri(appId: UpiAppId, upiUri: string): string {
  const app = UPI_APPS.find((a) => a.id === appId);
  if (!app) throw new SettleUpiError('VALIDATION_ERROR', `Unknown UPI app "${appId}".`);
  const query = upiUri.indexOf('?');
  if (!/^upi:\/\/pay\?/i.test(upiUri) || query === -1) {
    throw new SettleUpiError('VALIDATION_ERROR', 'Expected a upi://pay link.');
  }
  return `${app.scheme}${upiUri.slice(query)}`;
}
