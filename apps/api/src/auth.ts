import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { SettleUpiError } from '@settleupi/core';
import type { RequestHandler } from 'express';

export const ADMIN_ACTOR = 'admin';
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

export interface IssuedToken {
  token: string;
  expiresAt: string;
}

const b64 = (buf: Buffer | string): string => Buffer.from(buf).toString('base64url');

function sign(body: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(body).digest();
}

/** `base64url(payload).base64url(hmacSha256)`: stateless, so a restart does not log you out. */
export function issueToken(secret: string, now: Date = new Date()): IssuedToken {
  const payload: TokenPayload = {
    sub: ADMIN_ACTOR,
    iat: now.getTime(),
    exp: now.getTime() + TOKEN_TTL_MS,
  };
  const body = b64(JSON.stringify(payload));
  return {
    token: `${body}.${b64(sign(body, secret))}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

/** Returns the payload for a genuine, unexpired token; `null` for anything else. */
export function verifyToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts as [string, string];
  const expected = sign(body, secret);
  const given = Buffer.from(signature, 'base64url');
  // timingSafeEqual throws on different lengths, so check that first (length is not secret).
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<TokenPayload>;
    if (
      payload.sub !== ADMIN_ACTOR ||
      typeof payload.exp !== 'number' ||
      payload.exp <= now.getTime()
    ) {
      return null;
    }
    return payload as TokenPayload;
  } catch {
    return null;
  }
}

/** Compares digests so the check takes the same time whatever the lengths or the match point. */
export function passwordMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Express middleware: requires `Authorization: Bearer <token>` and sets `req.settleupiActor`. */
export function requireAdmin(secret: string): RequestHandler {
  return (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer (\S+)$/.exec(header);
    const payload = match?.[1] ? verifyToken(match[1], secret) : null;
    if (!payload) {
      next(new SettleUpiError('UNAUTHORIZED', 'Sign in to continue.'));
      return;
    }
    (req as { settleupiActor?: string }).settleupiActor = payload.sub;
    (req as { settleupiTokenExp?: number }).settleupiTokenExp = payload.exp;
    next();
  };
}
