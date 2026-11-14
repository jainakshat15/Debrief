import { z } from 'zod';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { defineRoute } from '@/lib/routes';
import { zBoolish, zId } from '@/lib/validation';
import { pollMessenger } from '@/features/messaging/server/poll';

/**
 * Near-real-time messaging by short polling (see docs/features/messaging.md): the open messenger calls this every
 * few seconds while the tab is visible. Works the same on Vercel (no long-lived functions) and Docker.
 */
export const GET = defineRoute({
  name: 'messaging.poll',
  auth: 'user',
  feature: 'messaging',
  query: z.object({
    as: z.enum(['teacher', 'student']),
    c: zId('cnv').optional(),
    after: z.iso.datetime().optional(),
    read: zBoolish.optional(),
  }),
  handler: async ({ query }) => {
    const ctx = query.as === 'teacher' ? await getTeacherContext() : await getStudentContext();
    return pollMessenger(ctx, {
      conversationId: query.c,
      after: query.after ? new Date(query.after) : undefined,
      markRead: query.read ?? false,
    });
  },
});
