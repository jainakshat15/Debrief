import { z } from 'zod';
import { answerLocalWork } from '@/lib/ai/local';
import { defineRoute } from '@/lib/routes';
import { zId } from '@/lib/validation';

/** The model's answer (in parts or whole), a sign of life, or what went wrong. */
export const POST = defineRoute({
  name: 'ai.desktop_answer',
  auth: 'user',
  params: z.object({ id: zId('alr') }),
  body: z.object({
    turn: z.number().int().min(1).max(1000),
    at: z.number().int().min(0).optional(),
    add: z.string().max(1_000_000).optional(),
    done: z.boolean().optional(),
    error: z.string().max(400).optional(),
    /** The app is closing: give the question to it again later. */
    again: z.boolean().optional(),
  }),
  maxBodyBytes: 2 * 1024 * 1024,
  handler: async ({ ctx, params, body }) => answerLocalWork(ctx.userId, params.id, body),
});
