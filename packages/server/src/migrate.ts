import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

export interface Migration {
  /** File name, e.g. `001_init.sql`. */
  name: string;
  sql: string;
}

export interface MigrateOptions {
  /** Folder of `*.sql` files, applied in file-name order. Defaults to this library's own. */
  directory?: string;
  /**
   * Namespace stored with each applied name so an app can add its own migrations next to
   * the library's without file-name clashes. Default `server`.
   */
  scope?: string;
}

/** Where the library's SQL lives. Same relative spot from `src/` and from the bundled `dist/`. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

// Arbitrary constant: concurrent app instances booting together queue on this lock.
const LOCK_KEY = 727_001;

export async function loadMigrations(directory: string): Promise<Migration[]> {
  const files = (await readdir(directory)).filter((f) => f.endsWith('.sql')).sort();
  return Promise.all(
    files.map(async (name) => ({ name, sql: await readFile(join(directory, name), 'utf8') })),
  );
}

/**
 * Applies migrations that have not run yet. Safe to call on every boot and from several
 * instances at once: everything happens in one transaction guarded by an advisory lock,
 * so a failed migration leaves nothing half-applied.
 *
 * @returns the names that were applied this time.
 */
export async function runMigrations(
  pool: Pool,
  migrations: Migration[],
  scope = 'server',
): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS settleupi_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const done = await client.query('SELECT name FROM settleupi_migrations');
    const seen = new Set(done.rows.map((r) => r.name as string));
    for (const migration of migrations) {
      const key = `${scope}/${migration.name}`;
      if (seen.has(key)) continue;
      await client.query(migration.sql);
      await client.query('INSERT INTO settleupi_migrations (name) VALUES ($1)', [key]);
      applied.push(key);
    }
    await client.query('COMMIT');
    return applied;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Creates or upgrades the SettleUPI tables. */
export async function migrate(pool: Pool, options: MigrateOptions = {}): Promise<string[]> {
  const migrations = await loadMigrations(options.directory ?? MIGRATIONS_DIR);
  return runMigrations(pool, migrations, options.scope);
}
