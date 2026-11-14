import { z } from 'zod';
import { zId } from '@/lib/validation';
import { pageContextSchema } from './lib/page-context';

/** Zod schemas for the assistant's route and actions. Isomorphic. */

export const MESSAGE_MAX = 4_000;

export const streamBodySchema = z
  .object({
    threadId: zId('ath').optional(),
    message: z
      .string()
      .trim()
      .min(1, 'Type a message.')
      .max(MESSAGE_MAX, 'Keep it under 4,000 characters.')
      .optional(),
    /** Continue after "Do it" on this action instead of a typed message. */
    resumeActionId: zId('aac').optional(),
    page: pageContextSchema.nullable().default(null),
  })
  .refine((b) => Boolean(b.message) !== Boolean(b.resumeActionId), {
    message: 'Send a message or continue after an action.',
    path: ['message'],
  });
export type StreamBody = z.input<typeof streamBodySchema>;

export const actionIdSchema = z.object({ actionId: zId('aac') });

export const updateActionSchema = z.object({
  actionId: zId('aac'),
  input: z.record(z.string(), z.unknown()),
});
