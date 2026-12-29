import { recordingWebhookJob } from '@/features/recording';
import { featureDisabled, notFound } from '@/lib/errors';
import { loadPlatformFeatures } from '@/lib/features';
import { enqueue } from '@/lib/jobs';
import { attachWebhookJob, ingestRecallWebhook, recallEnabled } from '@/lib/recall';
import { defineRoute } from '@/lib/routes';

/**
 * Recall.ai webhooks (bot status, recording/transcript/participant artifacts).
 * verify signature → store once per delivery id (webhook_events) → enqueue `recording.webhook` → 200 fast.
 * No route-level `feature` option: with no user or workspace it would reject every delivery while recording is in
 * beta. The route only refuses when recording is switched `off` on the platform; the job re-checks `recording` (and
 * access) for the class's teacher. Processing lives in the recording feature.
 */
export const POST = defineRoute({
  name: 'recording.webhook_intake',
  auth: 'none',
  rawBody: true,
  maxBodyBytes: 512 * 1024,
  handler: async ({ request, body, log }) => {
    if (!recallEnabled()) throw notFound('Webhook');
    if (((await loadPlatformFeatures()).recording?.status ?? 'off') === 'off') throw featureDisabled('recording');
    const ingested = await ingestRecallWebhook({ headers: request.headers, rawBody: body });
    // Always (re-)enqueue: the dedupe key makes this a no-op when a previous delivery already queued it, and it
    // recovers deliveries whose first attempt stored the event but crashed before queuing.
    const job = await enqueue(
      recordingWebhookJob,
      { webhookEventId: ingested.webhookEventId },
      {
        dedupeKey: `recall-webhook:${ingested.webhookEventId}`,
        orgId: ingested.owner.orgId,
        teacherId: ingested.owner.teacherId,
      },
    );
    if (!job.deduped) await attachWebhookJob(ingested.webhookEventId, job.id);
    log.info(
      { event: ingested.event.event, webhookEventId: ingested.webhookEventId, duplicate: ingested.duplicate },
      'recall webhook: queued',
    );
    return { received: true, duplicate: ingested.duplicate };
  },
});
