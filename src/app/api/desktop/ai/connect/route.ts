import { z } from 'zod';
import { connectLocalAi } from '@/features/_platform/server/ai-connections';
import { defineRoute } from '@/lib/routes';

/** The teacher chose a model on this computer to run their AI features. */
export const POST = defineRoute({
  name: 'ai.desktop_connect',
  auth: 'teacher',
  body: z.object({
    runtime: z.enum(['builtin', 'ollama']),
    model: z.string().regex(/^[\w.:/@-]{1,120}$/),
    label: z.string().trim().min(1).max(80),
    contextTokens: z.number().int().min(4096).max(65_536),
    chosenAgoSec: z.number().int().min(0).optional(),
  }),
  handler: async ({ ctx, body }) => {
    return { inUse: await connectLocalAi(ctx.userId, body) };
  },
});
