import { z } from 'zod';
import { jobRegistry } from '@/features/jobs';
import { drainJobs } from '@/lib/jobs';
import { defineRoute } from '@/lib/routes';

/** Vercel functions may run up to this long (seconds); drain stops claiming well before. */
export const maxDuration = 60;

const query = z.object({
  max: z.coerce.number().int().min(1).max(500).optional(),
});

/**
 * Runs due background jobs. Called every minute by Vercel Cron (`Authorization: Bearer $CRON_SECRET`) or any
 * scheduler in deployments without a long-running worker.
 */
const handler = defineRoute({
  name: 'platform.cron_jobs',
  auth: 'cron',
  query,
  handler: async ({ query: q, log }) => {
    const stats = await drainJobs(jobRegistry, { max: q.max ?? 100, timeMs: 45_000 });
    log.info(stats, 'cron: drained jobs');
    return stats;
  },
});

export const GET = handler;
export const POST = handler;
