import { z } from 'zod';
import { finishDriveCallback } from '@/features/recording';
import { getEnv } from '@/lib/env';
import { defineRoute } from '@/lib/routes';

/** Google sends the teacher back here after its permission page or folder chooser. */
export const GET = defineRoute({
  name: 'recording.drive_callback',
  auth: 'teacher',
  feature: 'recording',
  query: z.object({
    code: z.string().optional(),
    state: z.string().optional(),
    error: z.string().optional(),
    picked_file_ids: z.string().optional(),
  }),
  handler: async ({ query, ctx }) => {
    const result = await finishDriveCallback(ctx.userId, query);
    return new Response(null, {
      status: 302,
      headers: { location: `${getEnv().appUrl}/teach/recorder?drive=${result}`, 'cache-control': 'no-store' },
    });
  },
});
