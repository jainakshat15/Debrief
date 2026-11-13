import 'server-only';
import { z } from 'zod';
import { EMAIL_TEMPLATE_NAMES, sendEmailUnchecked } from '@/lib/email';
import { defineJob } from './define';

/** Jobs owned by the platform core (not by a feature). Aggregated in src/features/jobs.ts. */

const emailPayload = z.object({
  to: z.array(z.string().email()).min(1).max(50),
  template: z.enum(EMAIL_TEMPLATE_NAMES),
  data: z.record(z.string(), z.unknown()),
  idempotencyKey: z.string().max(256).optional(),
});

/** Transactional email that is not tied to a feature (invites, account mail). */
export const sendEmailJob = defineJob({
  name: 'platform.send_email',
  schema: emailPayload,
  maxAttempts: 6,
  backoff: { baseMs: 30_000, maxMs: 30 * 60_000 },
  handler: async (payload) => {
    const sent = await sendEmailUnchecked(payload);
    return { emailId: sent.id, provider: sent.provider };
  },
});

/** Email copy of a notification; re-checks the `notifications` feature for the owning teacher. */
export const notificationEmailJob = defineJob({
  name: 'notifications.send_email',
  feature: 'notifications',
  schema: emailPayload,
  maxAttempts: 6,
  backoff: { baseMs: 30_000, maxMs: 30 * 60_000 },
  handler: async (payload) => {
    const sent = await sendEmailUnchecked(payload);
    return { emailId: sent.id, provider: sent.provider };
  },
});

export const platformJobs = [sendEmailJob, notificationEmailJob] as const;
