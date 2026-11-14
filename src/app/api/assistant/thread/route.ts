import { getThreadView } from '@/features/assistant/server/threads';
import { defineRoute } from '@/lib/routes';

/** The teacher's open assistant conversation in the active workspace (null when there is none). */
export const GET = defineRoute({
  name: 'assistant.thread',
  auth: 'teacher',
  feature: 'assistant',
  handler: async ({ ctx }) => ({ thread: await getThreadView(ctx) }),
});
