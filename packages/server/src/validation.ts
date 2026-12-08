import { SettleUpiError } from '@settleupi/core';

export const LIMITS = {
  note: 200,
  customerName: 100,
  customerContact: 100,
  payerName: 80,
  rejectReason: 200,
  actor: 100,
  search: 100,
  metadataBytes: 4096,
  maxExpiryMinutes: 525_600, // one year
  csvChars: 2 * 1024 * 1024,
} as const;

export function invalid(message: string, details?: unknown): SettleUpiError {
  return new SettleUpiError('VALIDATION_ERROR', message, details);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Optional text: undefined/null/blank -> null, otherwise trimmed and length-capped. */
export function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid(`${field} must be text.`, { field });
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (trimmed.length > max) throw invalid(`${field} must be at most ${max} characters.`, { field });
  return trimmed;
}

export function requiredText(value: unknown, field: string, max: number): string {
  const text = optionalText(value, field, max);
  if (text === null) throw invalid(`${field} is required.`, { field });
  return text;
}

export function assertActor(actor: unknown): string {
  return requiredText(actor, 'actor', LIMITS.actor);
}

export function assertMetadata(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw invalid('metadata must be an object.', { field: 'metadata' });
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    json = undefined;
  }
  if (json === undefined)
    throw invalid('metadata must be JSON-serialisable.', { field: 'metadata' });
  if (json.length > LIMITS.metadataBytes) {
    throw invalid(`metadata must be under ${LIMITS.metadataBytes} bytes.`, { field: 'metadata' });
  }
  // Round-trip so what we store is exactly what we return (drops undefined, normalises Dates).
  return JSON.parse(json) as Record<string, unknown>;
}

/** `undefined` = "use the default", `null`/0 = never expire, otherwise whole minutes. */
export function parseExpiryMinutes(value: unknown, fallback: number | null): number | null {
  if (value === undefined) return fallback === 0 ? null : fallback;
  if (value === null || value === 0) return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > LIMITS.maxExpiryMinutes
  ) {
    throw invalid(
      `expiresInMinutes must be a whole number between 0 and ${LIMITS.maxExpiryMinutes}.`,
      { field: 'expiresInMinutes' },
    );
  }
  return value;
}
