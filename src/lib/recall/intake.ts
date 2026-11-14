import 'server-only';
import { eq } from 'drizzle-orm';
import { webhookEvents } from '@/db/schema';
import { getDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { AppError, validation } from '@/lib/errors';
import { isId } from '@/lib/ids';
import { parseRecallWebhook, type RecallWebhookEvent } from './schemas';
import { verifyRecallWebhook } from './webhook';

export interface IngestedRecallWebhook {
  webhookEventId: string;
  /** True when this delivery id was already stored (Recall/Svix retries). */
  duplicate: boolean;
  event: RecallWebhookEvent;
  /** Our ids from the bot's metadata (set when we created the bot), if present and well-formed. */
  owner: {
    orgId: string | null;
    teacherId: string | null;
    classId: string | null;
    recordingId: string | null;
  };
}

function metaId(
  metadata: Record<string, unknown> | undefined,
  key: string,
  prefix: Parameters<typeof isId>[1],
) {
  const v = metadata?.[key];
  return isId(v, prefix) ? v : null;
}

/**
 * Verifies a Recall webhook (HMAC, timestamp window, rotation-aware) and stores it once per delivery id in
 * `webhook_events`. Returns the stored event; the caller enqueues processing (`recording.webhook`).
 */
export async function ingestRecallWebhook(input: {
  headers: Headers;
  rawBody: string;
}): Promise<IngestedRecallWebhook> {
  const secrets = getEnv().recall.webhookSecrets;
  if (secrets.length === 0) {
    throw new AppError('UNAUTHENTICATED', {
      message: 'Webhook verification is not configured.',
      retryable: false,
    });
  }
  const { id } = verifyRecallWebhook({ headers: input.headers, rawBody: input.rawBody, secrets });

  let json: unknown;
  try {
    json = JSON.parse(input.rawBody) as unknown;
  } catch {
    throw validation({ _form: ['Body must be JSON'] }, 'Invalid webhook body.');
  }
  const event = parseRecallWebhook(json);
  const metadata = event.kind === 'unknown' ? undefined : event.metadata;
  const owner = {
    orgId: metaId(metadata, 'orgId', 'org'),
    teacherId: metaId(metadata, 'teacherId', 'usr'),
    classId: metaId(metadata, 'classId', 'cls'),
    recordingId: metaId(metadata, 'recordingId', 'rec'),
  };

  const db = getDb();
  const inserted = await db
    .insert(webhookEvents)
    .values({ provider: 'recall', externalId: id, eventType: event.event, payload: json, orgId: owner.orgId })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.externalId] })
    .returning({ id: webhookEvents.id });
  if (inserted[0]) return { webhookEventId: inserted[0].id, duplicate: false, event, owner };

  const [existing] = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(eq(webhookEvents.externalId, id))
    .limit(1);
  if (!existing)
    throw new AppError('INTERNAL', { message: 'Webhook dedupe conflict without a stored event.' });
  return { webhookEventId: existing.id, duplicate: true, event, owner };
}

/** Records the job id handling a stored webhook. */
export async function attachWebhookJob(webhookEventId: string, jobId: string): Promise<void> {
  await getDb().update(webhookEvents).set({ jobId }).where(eq(webhookEvents.id, webhookEventId));
}
