import { ERROR_HTTP_STATUS, UpiKitError, isUpiKitError } from '@upikit/core';
import type { UpiKitErrorBody } from '@upikit/core';
import type { ErrorRequestHandler } from 'express';

interface HttpishError {
  type?: unknown;
  status?: unknown;
  statusCode?: unknown;
}

/** body-parser failures (bad JSON, too large, wrong charset) are the client's fault. */
function bodyParserError(err: unknown): UpiKitError | null {
  const e = err as HttpishError | null;
  if (!e || typeof e !== 'object' || typeof e.type !== 'string') return null;
  if (e.type === 'entity.parse.failed')
    return new UpiKitError('VALIDATION_ERROR', 'Request body is not valid JSON.');
  if (e.type === 'entity.too.large')
    return new UpiKitError('VALIDATION_ERROR', 'Request body is too large.');
  if (
    e.type.startsWith('encoding.') ||
    e.type.startsWith('charset.') ||
    e.type === 'request.aborted'
  ) {
    return new UpiKitError('VALIDATION_ERROR', 'Request body could not be read.');
  }
  return null;
}

/**
 * Express error middleware: `UpiKitError` -> its HTTP status and `{ error: { code, message,
 * details? } }`; body-parser errors -> 400 VALIDATION_ERROR; anything else -> a generic 500
 * (logged server-side, never leaking messages or stacks).
 */
export const upiErrorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const known = isUpiKitError(err) ? (err as UpiKitError) : bodyParserError(err);
  if (known) {
    const body: UpiKitErrorBody = {
      error: { code: known.code, message: known.message },
    };
    if (known.details !== undefined) body.error.details = known.details;
    res.status(ERROR_HTTP_STATUS[known.code] || 500).json(body);
    return;
  }
  console.error(`[upikit] unhandled error on ${req.method} ${req.path}:`, err);
  const body: UpiKitErrorBody = {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' },
  };
  res.status(500).json(body);
};
