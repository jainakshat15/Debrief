import 'server-only';
import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { classes, recordings } from '@/db/schema';
import { getDb } from '@/lib/db';
import { defineJob, enqueue, type JobDefinition } from '@/lib/jobs';
import { recallEnabled } from '@/lib/recall';
import { zId } from '@/lib/validation';
import { reconcileScheduledBot, sweepPendingBots } from './server/bot';
import { importBotRecording, processWebhookEvent, syncBot } from './server/lifecycle';
import { transcribeUpload } from './server/upload';

/**
 * Recording jobs. All are gated on the `recording` feature for the owning teacher (`defineJob({ feature })`):
 * when the teacher turns recording off, queued jobs complete as `skipped` — except bot *removal*:
 * `recording.schedule-bot` and `recording.sweep-bots` always run (`alwaysRun`) and only gate creating a bot, so a
 * bot never joins a cancelled class or a class whose teacher turned recording off or lost access.
 */

/** Processes a stored Recall.ai webhook (enqueued by /api/webhooks/recall). */
export const recordingWebhookJob = defineJob({
  name: 'recording.webhook',
  feature: 'recording',
  // The owner in the job row comes from bot metadata (may be missing); `processWebhookEvent` re-checks `recording`
  // and access for the class's actual teacher, so a beta teacher's webhooks aren't skipped on the platform switch.
  alwaysRun: true,
  schema: z.object({ webhookEventId: zId('whe') }),
  maxAttempts: 8,
  handler: async ({ webhookEventId }) => processWebhookEvent(webhookEventId),
});

/**
 * Creates, moves or removes the scheduled bot of a class so it matches the class (time, link, cancelled).
 * Enqueue it whenever a class is created, rescheduled or cancelled:
 *   enqueue('recording.schedule-bot', { classId }, { orgId, teacherId })
 */
export const scheduleBotJob = defineJob({
  name: 'recording.schedule-bot',
  feature: 'recording',
  // Removal must run when recording is off or the teacher lost access; `reconcileScheduledBot` gates creation.
  alwaysRun: true,
  schema: z.object({ classId: zId('cls') }),
  maxAttempts: 6,
  backoff: { baseMs: 30_000, maxMs: 10 * 60_000 },
  handler: async ({ classId }) => ({ outcome: await reconcileScheduledBot(classId) }),
});

/** Polls a bot (webhook backstop; drives the fake provider's lifecycle). */
export const syncBotJob = defineJob({
  name: 'recording.sync-bot',
  feature: 'recording',
  schema: z.object({ recordingId: zId('rec') }),
  maxAttempts: 4,
  handler: async ({ recordingId }) => syncBot(recordingId),
});

/** Imports transcript + participants once the bot is done. Retries while Recall is still processing. */
export const importRecordingJob = defineJob({
  name: 'recording.import',
  feature: 'recording',
  schema: z.object({ recordingId: zId('rec') }),
  maxAttempts: 20,
  timeoutMs: 10 * 60_000,
  backoff: { baseMs: 20_000, maxMs: 10 * 60_000 },
  handler: async ({ recordingId }) => importBotRecording(recordingId),
});

export const transcribeUploadJob = defineJob({
  name: 'recording.transcribe-upload',
  feature: 'recording',
  schema: z.object({ recordingId: zId('rec') }),
  maxAttempts: 5,
  timeoutMs: 15 * 60_000,
  handler: async ({ recordingId }) => transcribeUpload(recordingId),
});

/**
 * Safety net run every 15 minutes (it re-queues itself): schedules bots for classes in the next 7 days that don't
 * have one yet (e.g. created before recording was turned on, or a missed `recording.schedule-bot`), and re-syncs
 * bots stuck in an active state. Started by `ensureReconciler()` (seed, recording UI, webhook processing).
 */
export const reconcileJob = defineJob({
  name: 'recording.reconcile',
  schema: z.object({ slot: z.number().int() }),
  maxAttempts: 2,
  handler: async ({ slot }) => {
    // No bot on this server: only forget bots scheduled before the key was removed, and stop re-queueing.
    if (!recallEnabled()) return sweepPendingBots({});
    const db = getDb();
    const now = new Date();
    const horizon = new Date(now.getTime() + 7 * 86_400_000);
    const upcoming = await db
      .select({ id: classes.id, orgId: classes.orgId, teacherId: classes.teacherId })
      .from(classes)
      .leftJoin(
        recordings,
        and(eq(recordings.classId, classes.id), inArray(recordings.status, ['pending', 'joining', 'waiting_room', 'recording'])),
      )
      .where(
        and(
          eq(classes.status, 'scheduled'),
          eq(classes.recordingSource, 'bot'),
          gte(classes.startsAt, new Date(now.getTime() - 30 * 60_000)),
          lte(classes.startsAt, horizon),
          isNull(recordings.id),
        ),
      )
      .limit(200);
    for (const c of upcoming) {
      await enqueue(scheduleBotJob, { classId: c.id }, { orgId: c.orgId, teacherId: c.teacherId, dedupeKey: `recording.schedule:${c.id}:${slot}` });
    }
    const stuck = await db
      .select({ id: recordings.id, orgId: recordings.orgId, teacherId: classes.teacherId })
      .from(recordings)
      .innerJoin(classes, eq(classes.id, recordings.classId))
      .where(
        and(
          eq(recordings.provider, 'recall'),
          or(
            inArray(recordings.status, ['joining', 'waiting_room', 'recording', 'processing']),
            and(eq(recordings.status, 'pending'), lte(recordings.joinAt, now)),
          ),
        ),
      )
      .limit(200);
    for (const r of stuck) {
      await enqueue(syncBotJob, { recordingId: r.id }, { orgId: r.orgId, teacherId: r.teacherId, dedupeKey: `recording.sync:${r.id}:r${slot}` });
    }
    const swept = await sweepPendingBots({});
    await ensureReconciler(slot + 1);
    return { scheduled: upcoming.length, resynced: stuck.length, ...swept };
  },
});

/**
 * Removes scheduled (pending) bots that are no longer wanted — recording turned off at any level (platform,
 * institute, teacher), the teacher lost access, the class was cancelled. Enqueued when a switch turns recording off
 * (`enqueue('recording.sweep-bots', { orgId?, teacherId? })`) and run by the reconcile job every 15 minutes.
 */
export const sweepBotsJob = defineJob({
  name: 'recording.sweep-bots',
  feature: 'recording',
  alwaysRun: true,
  schema: z.object({ orgId: zId('org').optional(), teacherId: zId('usr').optional() }),
  maxAttempts: 3,
  handler: async (scope) => sweepPendingBots(scope),
});

const RECONCILE_EVERY_MS = 15 * 60_000;

/** Makes sure the next reconcile run is queued (idempotent per 15-minute slot). */
export async function ensureReconciler(nextSlot?: number): Promise<void> {
  const slot = nextSlot ?? Math.floor(Date.now() / RECONCILE_EVERY_MS);
  await enqueue(reconcileJob, { slot }, { runAt: new Date(slot * RECONCILE_EVERY_MS), dedupeKey: `recording.reconcile:${slot}` });
}

export const jobs: readonly JobDefinition[] = [
  recordingWebhookJob,
  scheduleBotJob,
  sweepBotsJob,
  syncBotJob,
  importRecordingJob,
  transcribeUploadJob,
  reconcileJob,
];
