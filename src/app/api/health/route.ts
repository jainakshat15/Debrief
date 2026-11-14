import { pingDb } from '@/lib/db';
import { errorForLog } from '@/lib/logger';
import { defineRoute, json } from '@/lib/routes';

/** Liveness + database check for load balancers and Docker HEALTHCHECK. 503 when the database is unreachable. */
export const GET = defineRoute({
  name: 'platform.health',
  auth: 'none',
  handler: async ({ requestId, log }) => {
    const version = process.env.APP_VERSION ?? 'dev';
    try {
      await pingDb();
      return json(
        { ok: true, data: { status: 'ok', db: 'ok', version, time: new Date().toISOString() } },
        200,
        requestId,
      );
    } catch (error) {
      log.error({ err: errorForLog(error) }, 'health: database unreachable');
      return json({ ok: false, data: { status: 'degraded', db: 'error', version } }, 503, requestId);
    }
  },
});
