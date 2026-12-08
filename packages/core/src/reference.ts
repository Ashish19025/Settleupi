import { SettleUpiError } from './errors';

/** Crockford base32: no I, L, O or U, so a reference read out over the phone is unambiguous. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function randomBytes(count: number): Uint8Array {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } })
    .crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new SettleUpiError(
      'INTERNAL_ERROR',
      'No secure random source (globalThis.crypto.getRandomValues). Use Node 20+ or a modern browser.',
    );
  }
  return cryptoObj.getRandomValues(new Uint8Array(count));
}

function randomBase32(length: number): string {
  // 32 divides 256 exactly, so `byte & 31` is uniform — no modulo bias.
  const bytes = randomBytes(length);
  let out = '';
  for (const byte of bytes) out += ALPHABET[byte & 31];
  return out;
}

/**
 * Short human-readable payment reference such as `STL7F3K2Q9MA`. Sent as the UPI
 * note so it often shows up in the bank narration, which reconciliation can use.
 */
export function generateReference(prefix = 'STL', length = 9): string {
  if (!/^[A-Z0-9]{0,6}$/.test(prefix)) {
    throw new SettleUpiError(
      'VALIDATION_ERROR',
      'Reference prefix must be up to 6 letters or digits.',
    );
  }
  return `${prefix}${randomBase32(length)}`;
}

/**
 * Unguessable public id for a payment link (`/pay/<slug>`). 16 characters = 80 bits,
 * so links cannot be enumerated.
 */
export function generateSlug(length = 16): string {
  return randomBase32(length).toLowerCase();
}

export function isValidSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[0-9a-hjkmnp-tv-z]{8,64}$/.test(slug);
}

export function isValidReference(reference: unknown): reference is string {
  return typeof reference === 'string' && /^[A-Z0-9]{4,35}$/.test(reference);
}
