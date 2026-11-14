import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';

/**
 * Processes a stored Recall.ai webhook (enqueued by /api/webhooks/recall). Stub until phase 2: the recording
 * feature agent implements status updates, transcript/participant import and follow-up jobs here.
 */
export const recordingWebhookJob = defineJob({
  name: 'recording.webhook',
  feature: 'recording',
  schema: z.object({ webhookEventId: zId('whe') }),
  maxAttempts: 8,
  handler: async ({ webhookEventId }, ctx) => {
    ctx.log.info({ webhookEventId }, 'recording.webhook: stub handler (implemented in phase 2)');
    return { handled: false };
  },
});

export const jobs: readonly JobDefinition[] = [recordingWebhookJob];
