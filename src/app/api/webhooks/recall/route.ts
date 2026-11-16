import { recordingWebhookJob } from '@/features/recording';
import { enqueue } from '@/lib/jobs';
import { attachWebhookJob, ingestRecallWebhook } from '@/lib/recall';
import { defineRoute } from '@/lib/routes';

/**
 * Recall.ai webhooks (bot status, recording/transcript/participant artifacts).
 * verify signature → store once per delivery id (webhook_events) → enqueue `recording.webhook` → 200 fast.
 * No route-level `feature` gate: with no user or workspace, it could only check the platform switch, which rejects
 * every delivery while recording is in beta. The job re-checks `recording` (and access) for the owning teacher;
 * processing lives in the recording feature.
 */
export const POST = defineRoute({
  name: 'recording.webhook_intake',
  auth: 'none',
  rawBody: true,
  maxBodyBytes: 512 * 1024,
  handler: async ({ request, body, log }) => {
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
