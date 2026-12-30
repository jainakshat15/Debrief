import { z } from 'zod';
import { claimLocalWork } from '@/lib/ai/local';
import { defineRoute } from '@/lib/routes';

const names = z.array(z.string().max(200)).max(200);

/** The next question for the model on this computer, if the teacher uses one that is here. */
export const POST = defineRoute({
  name: 'ai.desktop_work',
  auth: 'user',
  body: z.object({ builtin: names, ollama: names }),
  handler: async ({ ctx, body }) => claimLocalWork(ctx.userId, body),
});
