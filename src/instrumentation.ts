/**
 * Server start hook (Node runtime only):
 * - validates the environment (fails fast with a readable list of problems);
 * - applies migrations automatically for PGlite (zero-setup dev) or when DB_AUTO_MIGRATE=true;
 * - registers the job registry and, with JOBS_INLINE (default for PGlite and on Vercel), runs due jobs in-process.
 * Skipped during `next build` so builds need no runtime secrets.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;

  const { getEnv } = await import('@/lib/env');
  const env = getEnv();
  const { logger, errorForLog } = await import('@/lib/logger');

  if (env.db.autoMigrate) {
    const { migrateDb } = await import('@/lib/db');
    await migrateDb();
    logger.info({ db: env.db.kind }, 'db: migrations applied');
  }

  const { installPlatformHooks } = await import('@/features/platform-hooks');
  installPlatformHooks();

  const { jobRegistry, jobScheduler } = await import('@/features/jobs');
  const { drainJobs, setJobRegistry } = await import('@/lib/jobs');

  if (!env.jobs.inline) {
    setJobRegistry(jobRegistry, null);
    return;
  }

  let running = false;
  let again = false;
  const drain = async () => {
    // A job queued while a drain is finishing would otherwise wait for the next one.
    again = running;
    if (running) return;
    running = true;
    try {
      do {
        again = false;
        await drainJobs(jobRegistry, { max: 25, timeMs: 20_000, scheduler: jobScheduler });
      } while (again);
    } finally {
      running = false;
    }
  };
  setJobRegistry(jobRegistry, drain);
  if (env.jobs.serverless) return;
  const interval = setInterval(
    () => {
      drain().catch((error: unknown) =>
        logger.error({ err: errorForLog(error) }, 'jobs: inline poll failed'),
      );
    },
    Math.max(env.jobs.pollMs * 5, 5000),
  );
  interval.unref();
  logger.info('jobs: inline mode (in-process poller); use `npm run worker` or the cron route in production');
}
