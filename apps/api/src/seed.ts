import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SettleUpiError } from '@settleupi/core';
import { PostgresStore, migrate } from '@settleupi/server';
import pg from 'pg';
import { seedDemoData } from './demo-data';
import { APP_MIGRATIONS_DIR } from './paths';

/**
 * `npm run seed -w @settleupi/api`: inserts demo payments into DATABASE_URL and writes
 * demo/sample-statement.csv. Run it against a development database only.
 */
async function run(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required.');
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await migrate(pool);
    await migrate(pool, { directory: APP_MIGRATIONS_DIR, scope: 'api' });
    const { created, csv } = await seedDemoData(new PostgresStore(pool));
    const file = fileURLToPath(new URL('../demo/sample-statement.csv', import.meta.url));
    await mkdir(fileURLToPath(new URL('../demo/', import.meta.url)), { recursive: true });
    await writeFile(file, csv, 'utf8');
    console.log(`Created ${created} demo payments.`);
    console.log(`Sample statement written to ${file}:\n`);
    console.log(csv);
  } catch (err) {
    if (err instanceof SettleUpiError && err.code === 'CONFLICT') {
      console.error(
        'Demo data is already in this database (a payment for Rahul Verma exists). Nothing changed.',
      );
      process.exitCode = 1;
    } else {
      throw err;
    }
  } finally {
    await pool.end();
  }
}

run().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
