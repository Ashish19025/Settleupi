import { SettleUpiError } from './errors';

/**
 * The UTR (Unique Transaction Reference) is the 12-digit number every UPI app shows
 * after a payment. Google Pay calls it "UPI transaction ID", PhonePe "UTR", Paytm
 * "UPI Ref No.", BHIM "UPI Ref ID"; bank SMS usually say "UPI Ref".
 */
export const UTR_LENGTH = 12;

/** Strips the spaces and dashes people paste in: "4123 4567 8901" → "412345678901". */
export function normalizeUtr(input: string): string {
  return input.replace(/[\s-]/g, '');
}

export function isValidUtr(input: unknown): input is string {
  if (typeof input !== 'string') return false;
  const utr = normalizeUtr(input);
  // Twelve identical digits (000000000000, 111111111111…) are a placeholder, never a real UTR.
  return /^\d{12}$/.test(utr) && !/^(\d)\1{11}$/.test(utr);
}

export function assertUtr(input: unknown): string {
  if (!isValidUtr(input)) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      'UTR must be the 12-digit number shown in your UPI app after paying.',
    );
  }
  return normalizeUtr(input);
}

/**
 * Finds every stand-alone 12-digit number in free text such as a bank-statement
 * narration ("UPI/412345678901/Payment from Asha/..."). Longer digit runs (account
 * numbers, card numbers) are ignored rather than cut into pieces.
 */
export function extractUtrCandidates(text: string): string[] {
  const found = new Set<string>();
  // No look-behind: some JavaScript engines in older React Native builds lack it.
  const pattern = /(^|\D)(\d{12})(?=\D|$)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const candidate = match[2];
    if (candidate && isValidUtr(candidate)) found.add(candidate);
    // The trailing non-digit was only looked at, so the next search starts right after the 12 digits.
  }
  return [...found];
}
