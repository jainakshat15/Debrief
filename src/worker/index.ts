/**
 * Long-running job worker for Docker/VM deployments: `npm run worker`.
 * Polls the `jobs` table (FOR UPDATE SKIP LOCKED), runs handlers with retries/backoff, reaps stuck jobs and shuts
 * down gracefully on SIGTERM/SIGINT (in-flight jobs get a grace period, then are aborted and retried later).
 * Run any number of workers side by side. With PGlite the database file can't be shared with a running app.
 */
import { jobRegistry, jobScheduler } from '@/features/jobs';
import { installPlatformHooks } from '@/features/platform-hooks';
import { closeDb, migrateDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { runWorker, setJobRegistry } from '@/lib/jobs';
import { errorForLog, logger } from '@/lib/logger';

async function main(): Promise<void> {
  const env = getEnv();
  if (env.db.kind === 'pglite') {
    logger.warn('worker: using PGlite — do not run the app against the same data directory at the same time');
  }
  if (env.db.autoMigrate) await migrateDb();
  installPlatformHooks();
  setJobRegistry(jobRegistry, null);

  const controller = new AbortController();
  const stop = (signal: string) => {
    if (controller.signal.aborted) return;
    logger.info({ signal }, 'worker: shutdown requested');
    controller.abort();
  };
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('SIGINT', () => stop('SIGINT'));

  await runWorker(jobRegistry, { signal: controller.signal, scheduler: jobScheduler });
  await closeDb();
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    logger.fatal({ err: errorForLog(error) }, 'worker: crashed');
    process.exit(1);
  });
