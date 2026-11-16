import 'server-only';
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { classBatches, classSummaries, classes, recordings } from '@/db/schema';
import { jobRegistry } from '@/features/jobs';
import { getDb } from '@/lib/db';
import type { FeatureKey } from '@/lib/features/keys';
import { drainJobs } from '@/lib/jobs';
import { advanceFakeBot, fakeWebhookEvent, signRecallWebhook } from '@/lib/recall';
import { reconcileScheduledBot } from './server/bot';
import { syncBot } from './server/lifecycle';
import { makeStudent, makeTeacher } from '@/lib/testing';

/** Test helpers shared by the recording family's integration tests (never imported by app code). */

export const WEBHOOK_SECRET = `whsec_${randomBytes(32).toString('base64')}`;

export const ALL_RECORDING_FEATURES: FeatureKey[] = [
  'scheduling',
  'syllabus',
  'recording',
  'attendance',
  'summaries',
  'class_qa',
  'notifications',
  'student_portal',
];

/** A teacher (Priya) with Aarav and Sneha in one batch, and a scheduled class with a Meet link. */
export async function makeClassWorld(options: { features?: FeatureKey[]; startsInMin?: number; source?: 'bot' | 'link' } = {}) {
  const teacher = await makeTeacher({ features: options.features ?? ALL_RECORDING_FEATURES, name: 'Priya Sharma' });
  const aarav = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Aarav Patel' });
  const sneha = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, batchId: aarav.batchId, name: 'Sneha Iyer' });
  const cls = await makeClass(teacher, aarav.batchId, options);
  return { teacher, aarav, sneha, cls, batchId: aarav.batchId };
}

export async function makeClass(
  teacher: { userId: string; orgId: string },
  batchId: string | null,
  options: { startsInMin?: number; source?: 'bot' | 'link'; title?: string } = {},
) {
  const db = getDb();
  const [cls] = await db
    .insert(classes)
    .values({
      orgId: teacher.orgId,
      teacherId: teacher.userId,
      title: options.title ?? 'Graphs Deep-Dive',
      startsAt: new Date(Date.now() + (options.startsInMin ?? 24 * 60) * 60_000),
      durationMin: 50,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingPlatform: 'google_meet',
      recordingSource: options.source ?? 'bot',
    })
    .returning();
  if (!cls) throw new Error('class insert failed');
  if (batchId) await db.insert(classBatches).values({ classId: cls.id, batchId, orgId: teacher.orgId });
  return cls;
}

/** A class recorded by the fake bot and imported (transcript, participants, speaker timeline): `needs_review`. */
export async function recordedClass(options: { features?: FeatureKey[] } = {}) {
  const world = await makeClassWorld(options);
  await reconcileScheduledBot(world.cls.id);
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, world.cls.id));
  advanceFakeBot(rec?.recallBotId as string, 'done');
  await syncBot(rec?.id as string);
  await drainAll();
  return { ...world, recordingId: rec?.id as string };
}

/** Marks a class reviewed (`ready`) with a summary published to `audienceBatchIds` (empty = all its batches). */
export async function shareClass(cls: { id: string; orgId: string }, audienceBatchIds: string[] = []) {
  const db = getDb();
  await db
    .update(classes)
    .set({ status: 'ready', sections: { summary: true, recording: true, todos: true, content: true, qa: true } })
    .where(eq(classes.id, cls.id));
  await db
    .insert(classSummaries)
    .values({ orgId: cls.orgId, classId: cls.id, status: 'ready', tldr: 'We covered BFS.', publishedAt: new Date(), audienceBatchIds })
    .onConflictDoUpdate({ target: classSummaries.classId, set: { status: 'ready', tldr: 'We covered BFS.', publishedAt: new Date(), audienceBatchIds } });
}

let deliveries = 0;

/** A signed Recall webhook request (as Recall/Svix would send it). */
export function recallRequest(
  event: string,
  botId: string,
  options: { id?: string; timestamp?: number; subCode?: string | null; secret?: string; metadata?: Record<string, unknown>; updatedAt?: Date } = {},
) {
  const body = JSON.stringify(
    fakeWebhookEvent({ event, botId, subCode: options.subCode ?? null, metadata: options.metadata ?? {}, ...(options.updatedAt ? { updatedAt: options.updatedAt } : {}) }),
  );
  const headers = signRecallWebhook({
    secret: options.secret ?? WEBHOOK_SECRET,
    rawBody: body,
    id: options.id ?? `msg_${Date.now().toString(36)}_${deliveries++}`,
    timestamp: options.timestamp ?? Math.floor(Date.now() / 1000),
  });
  return new Request('http://localhost/api/webhooks/recall', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body,
  });
}

/** Runs every due job until the queue is quiet. */
export async function drainAll(rounds = 5) {
  for (let i = 0; i < rounds; i++) {
    const stats = await drainJobs(jobRegistry, { max: 100 });
    if (stats.claimed === 0) return;
  }
}
