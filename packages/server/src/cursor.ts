import { invalid } from './validation';

export interface CursorPosition {
  createdAt: string;
  id: string;
}

/** Opaque to callers; the position is (createdAt, id) of the last row on the page. */
export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify([position.createdAt, position.id])).toString('base64url');
}

export function decodeCursor(cursor: string): CursorPosition {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === 2) {
      const [createdAt, id] = parsed as unknown[];
      if (
        typeof createdAt === 'string' &&
        typeof id === 'string' &&
        id.length > 0 &&
        id.length <= 64 &&
        /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(createdAt) &&
        Number.isFinite(Date.parse(createdAt))
      ) {
        return { createdAt, id };
      }
    }
  } catch {
    // fall through to the validation error
  }
  throw invalid('cursor is not valid.', { field: 'cursor' });
}
