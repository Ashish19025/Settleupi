import { assertVpa } from '@settleupi/core';

export interface Config {
  /** Required by `main`; tests and `createApp({ store })` can leave it out. */
  databaseUrl: string | null;
  adminPassword: string;
  sessionSecret: string;
  /** Initial payee, used until the merchant saves settings. */
  payeeVpa: string;
  payeeName: string;
  corsOrigins: string[];
  port: number;
  /** Express `trust proxy` value. `false` = trust nobody. */
  trustProxy: boolean | number | string;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

export interface LoadConfigOptions {
  /** `main` sets this; the library-style `createApp` does not need a database URL. */
  requireDatabase?: boolean;
}

function parseTrustProxy(raw: string | undefined, problems: string[]): Config['trustProxy'] {
  const value = (raw ?? '').trim();
  if (value === '' || value === 'false' || value === '0') return false;
  // A bare `true` would trust every X-Forwarded-For hop and let clients dodge rate limits,
  // so it means "one proxy in front" instead.
  if (value === 'true') return 1;
  if (/^\d+$/.test(value)) return Number(value);
  if (/^[\w.:/,\s-]+$/.test(value)) return value;
  problems.push('TRUST_PROXY must be a number, "true", "false" or a list of trusted subnets.');
  return false;
}

/**
 * Reads and validates the environment. Collects every problem before throwing so the
 * operator fixes them in one go. Error messages name variables, never their values.
 */
export function loadConfig(env: NodeJS.ProcessEnv, options: LoadConfigOptions = {}): Config {
  const problems: string[] = [];

  const databaseUrl = env.DATABASE_URL?.trim() || null;
  if (options.requireDatabase && !databaseUrl) problems.push('DATABASE_URL is required.');

  const adminPassword = env.ADMIN_PASSWORD ?? '';
  if (adminPassword.length < 8)
    problems.push('ADMIN_PASSWORD is required and must be at least 8 characters.');

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 32)
    problems.push('SESSION_SECRET is required and must be at least 32 characters.');

  let payeeVpa = env.PAYEE_VPA?.trim() || 'demo.merchant@okaxis';
  try {
    payeeVpa = assertVpa(payeeVpa);
  } catch {
    problems.push('PAYEE_VPA must look like name@bank.');
  }
  const payeeName = env.PAYEE_NAME?.trim() || 'Demo Merchant';
  if (payeeName.length > 50) problems.push('PAYEE_NAME must be at most 50 characters.');

  const rawPort = env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 4000;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    problems.push('PORT must be a number from 1 to 65535.');

  const corsOrigins = (env.CORS_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    try {
      const url = new URL(origin);
      if (url.origin !== origin) throw new Error('has a path');
    } catch {
      problems.push(
        'CORS_ORIGIN must be a comma-separated list of origins like https://app.example.com.',
      );
      break;
    }
  }

  const trustProxy = parseTrustProxy(env.TRUST_PROXY, problems);

  if (problems.length > 0) throw new ConfigError(problems);
  return {
    databaseUrl,
    adminPassword,
    sessionSecret,
    payeeVpa,
    payeeName,
    corsOrigins,
    port,
    trustProxy,
  };
}
