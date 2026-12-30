import { z } from 'zod';
import { extensionSession, noteRecorder } from '@/features/recording';
import { defineRoute } from '@/lib/routes';

/** Who is signed in, their Drive and nearby classes, for the class recorder extension. */
export const GET = defineRoute({
  name: 'recording.extension_session',
  auth: 'teacher',
  query: z.object({ v: z.string().regex(/^[\d.]{1,20}$/).optional().catch(undefined) }),
  handler: async ({ ctx, query }) => {
    await noteRecorder(ctx.userId, query.v ?? null);
    return extensionSession(ctx);
  },
});
