import { migrate } from '@settleupi/server';
import pg from 'pg';
import { createApp } from './app';
import { ConfigError, loadConfig } from './config';
import { APP_MIGRATIONS_DIR } from './paths';

const EXPIRE_INTERVAL_MS = 5 * 60_000;

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env, { requireDatabase: true });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const pool = new pg.Pool({ connectionString: config.databaseUrl ?? undefined, max: 10 });
  // An idle client dropped by the server must not crash the process.
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));

  await migrate(pool); // library tables
  await migrate(pool, { directory: APP_MIGRATIONS_DIR, scope: 'api' }); // settings table

  const { app, collect } = createApp({ config, pool });

  const sweep = setInterval(() => {
    collect.expireStale().catch((err: unknown) => {
      console.error('[expire] sweep failed:', err instanceof Error ? err.message : err);
    });
  }, EXPIRE_INTERVAL_MS);
  sweep.unref();

  const server = app.listen(config.port, () => {
    console.log(`SettleUPI API listening on :${config.port}`);
  });
  // Longer than typical load-balancer idle timeouts, so keep-alive connections are not cut mid-request.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down`);
    clearInterval(sweep);
    // Hard stop if connections will not drain.
    setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => {
      pool.end().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error('Failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
