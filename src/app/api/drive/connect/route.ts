import { z } from 'zod';
import { driveConnectUrl } from '@/features/recording';
import { defineRoute } from '@/lib/routes';

/** Sends the teacher to Google: to give Drive access, or (`mode=pick`) to choose a folder. */
export const GET = defineRoute({
  name: 'recording.drive_connect',
  auth: 'teacher',
  feature: 'recording',
  query: z.object({ mode: z.enum(['connect', 'pick']).default('connect') }),
  handler: async ({ query, ctx }) =>
    new Response(null, {
      status: 302,
      headers: { location: await driveConnectUrl(ctx.userId, query.mode), 'cache-control': 'no-store' },
    }),
});
