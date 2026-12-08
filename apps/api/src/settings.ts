import { SettleUpiError, assertVpa, sanitizeUpiText } from '@settleupi/core';
import type { Payee } from '@settleupi/core';
import type { Pool } from 'pg';

/** Merchant-editable settings. `defaultExpiryMinutes: 0` means links never expire. */
export interface Settings {
  payeeVpa: string;
  payeeName: string;
  merchantCode: string | null;
  defaultExpiryMinutes: number;
}

export interface SettingsStore {
  get(): Promise<Settings | null>;
  set(settings: Settings): Promise<void>;
}

export const DEFAULT_EXPIRY_MINUTES = 2880;
const MAX_EXPIRY_MINUTES = 525_600;

function invalid(message: string, field: string): SettleUpiError {
  return new SettleUpiError('VALIDATION_ERROR', message, { field });
}

/** Validates a `PUT /settings` body with core's helpers. Unknown fields are ignored. */
export function parseSettings(body: unknown): Settings {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new SettleUpiError('VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const input = body as Record<string, unknown>;

  const payeeVpa = assertVpa(input.payeeVpa);

  if (typeof input.payeeName !== 'string') throw invalid('payeeName is required.', 'payeeName');
  const payeeName = input.payeeName.trim();
  if (payeeName === '' || payeeName.length > 50) {
    throw invalid('payeeName must be 1 to 50 characters.', 'payeeName');
  }
  // UPI apps drop unusual characters; refuse a name that would end up empty in the link.
  if (sanitizeUpiText(payeeName, 50) === '') {
    throw invalid('payeeName must contain letters or digits.', 'payeeName');
  }

  let merchantCode: string | null = null;
  if (
    input.merchantCode !== undefined &&
    input.merchantCode !== null &&
    input.merchantCode !== ''
  ) {
    if (typeof input.merchantCode !== 'string' || !/^\d{4}$/.test(input.merchantCode)) {
      throw invalid('merchantCode must be 4 digits.', 'merchantCode');
    }
    merchantCode = input.merchantCode;
  }

  const expiry = input.defaultExpiryMinutes;
  if (
    typeof expiry !== 'number' ||
    !Number.isInteger(expiry) ||
    expiry < 0 ||
    expiry > MAX_EXPIRY_MINUTES
  ) {
    throw invalid(
      `defaultExpiryMinutes must be a whole number from 0 (never) to ${MAX_EXPIRY_MINUTES}.`,
      'defaultExpiryMinutes',
    );
  }
  return { payeeVpa, payeeName, merchantCode, defaultExpiryMinutes: expiry };
}

export class MemorySettingsStore implements SettingsStore {
  private value: Settings | null = null;
  async get(): Promise<Settings | null> {
    return this.value ? { ...this.value } : null;
  }
  async set(settings: Settings): Promise<void> {
    this.value = { ...settings };
  }
}

const KEY = 'merchant';

export class PgSettingsStore implements SettingsStore {
  constructor(private readonly pool: Pool) {}

  async get(): Promise<Settings | null> {
    const { rows } = await this.pool.query('SELECT value FROM settleupi_settings WHERE key = $1', [
      KEY,
    ]);
    return (rows[0]?.value as Settings | undefined) ?? null;
  }

  async set(settings: Settings): Promise<void> {
    await this.pool.query(
      `INSERT INTO settleupi_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [KEY, JSON.stringify(settings)],
    );
  }
}

/** Env values are the defaults until the merchant saves their own. */
export function createSettingsReader(
  store: SettingsStore,
  defaults: Pick<Settings, 'payeeVpa' | 'payeeName'>,
): {
  current(): Promise<Settings>;
  payee(): Promise<Payee>;
  defaultExpiry(): Promise<number | null>;
} {
  const current = async (): Promise<Settings> =>
    (await store.get()) ?? {
      payeeVpa: defaults.payeeVpa,
      payeeName: defaults.payeeName,
      merchantCode: null,
      defaultExpiryMinutes: DEFAULT_EXPIRY_MINUTES,
    };
  return {
    current,
    async payee() {
      const s = await current();
      return { vpa: s.payeeVpa, name: s.payeeName, merchantCode: s.merchantCode };
    },
    async defaultExpiry() {
      const { defaultExpiryMinutes } = await current();
      return defaultExpiryMinutes === 0 ? null : defaultExpiryMinutes;
    },
  };
}
