import { SettleUpiError } from './errors';

/**
 * A UPI ID (VPA) looks like `name@bank`: a handle of letters, digits, dot, dash or
 * underscore, then `@` and the provider's handle. This is a format check only — it
 * cannot tell whether the ID exists or whether it is a merchant ID.
 */
const VPA_PATTERN = /^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9.-]{1,63}$/;

export function normalizeVpa(vpa: string): string {
  return vpa.trim().toLowerCase();
}

export function isValidVpa(vpa: unknown): vpa is string {
  return typeof vpa === 'string' && VPA_PATTERN.test(normalizeVpa(vpa));
}

export function assertVpa(vpa: unknown): string {
  if (!isValidVpa(vpa)) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      'UPI ID must look like name@bank (letters, digits, dot, dash or underscore).',
    );
  }
  return normalizeVpa(vpa);
}
