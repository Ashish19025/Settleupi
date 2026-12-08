/**
 * Every error SettleUPI raises on purpose is a `SettleUpiError` with a stable `code`.
 * The server turns it into `{ error: { code, message, details } }` with the matching
 * HTTP status, and the client turns that JSON back into a `SettleUpiError`, so the same
 * `code` can be checked on both sides of the wire.
 */
export type SettleUpiErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'PAYMENT_EXPIRED'
  | 'UTR_ALREADY_USED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'NETWORK_ERROR'
  | 'INTERNAL_ERROR';

export const ERROR_HTTP_STATUS: Readonly<Record<SettleUpiErrorCode, number>> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  PAYMENT_EXPIRED: 410,
  UTR_ALREADY_USED: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  RATE_LIMITED: 429,
  CONFLICT: 409,
  NETWORK_ERROR: 0,
  INTERNAL_ERROR: 500,
};

export interface SettleUpiErrorBody {
  error: {
    code: SettleUpiErrorCode;
    message: string;
    details?: unknown;
  };
}

export class SettleUpiError extends Error {
  readonly code: SettleUpiErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: SettleUpiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'SettleUpiError';
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    if (details !== undefined) this.details = details;
    // Keeps `instanceof` working when compiled down to ES5-style classes.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): SettleUpiErrorBody {
    const body: SettleUpiErrorBody = { error: { code: this.code, message: this.message } };
    if (this.details !== undefined) body.error.details = this.details;
    return body;
  }
}

export function isSettleUpiError(value: unknown): value is SettleUpiError {
  return (
    value instanceof SettleUpiError ||
    (typeof value === 'object' &&
      value !== null &&
      (value as { name?: unknown }).name === 'SettleUpiError' &&
      typeof (value as { code?: unknown }).code === 'string')
  );
}

const KNOWN_CODES = new Set(Object.keys(ERROR_HTTP_STATUS));

export function isSettleUpiErrorCode(value: unknown): value is SettleUpiErrorCode {
  return typeof value === 'string' && KNOWN_CODES.has(value);
}
