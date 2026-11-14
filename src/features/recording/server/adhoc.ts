import 'server-only';
import { inArray } from 'drizzle-orm';
import { batches, classBatches, classes } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, inOrg } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { detectMeetingPlatform, isSupportedMeetingUrl } from '@/lib/recall';
import { track } from '@/lib/usage';
import { sendBotNow } from './bot';
import { loadTeacherClass } from './classes';

const LINK_ERROR = 'Use a Zoom, Google Meet, Microsoft Teams or Webex meeting link.';

/**
 * "Record by link" for a meeting that is happening now: creates a class for it (the scheduling feature owns the
 * classes table; this is the one row we insert, flagged `recordingSource = 'link'`) and sends the bot right away.
 */
export async function recordAdHoc(
  ctx: TeacherContext,
  input: { title: string; meetingUrl: string; batchIds: string[] },
) {
  requireFeature(ctx, 'recording');
  if (!isSupportedMeetingUrl(input.meetingUrl)) {
    throw new AppError('VALIDATION', { message: LINK_ERROR, fieldErrors: { meetingUrl: [LINK_ERROR] } });
  }
  const db = getDb();
  const batchIds = [...new Set(input.batchIds)];
  if (batchIds.length) {
    const found = await db
      .select({ id: batches.id })
      .from(batches)
      .where(inOrg(batches, ctx.orgId, inArray(batches.id, batchIds)));
    if (found.length !== batchIds.length) {
      throw new AppError('VALIDATION', { message: 'Pick batches from this workspace.', fieldErrors: { batchIds: ['Pick batches from this workspace.'] } });
    }
  }
  const platform = detectMeetingPlatform(input.meetingUrl);
  const [cls] = await db
    .insert(classes)
    .values({
      orgId: ctx.orgId,
      teacherId: ctx.userId,
      title: input.title,
      startsAt: new Date(),
      durationMin: 60,
      meetingUrl: input.meetingUrl,
      meetingPlatform: platform,
      recordingSource: 'link',
      status: 'scheduled',
    })
    .returning();
  if (!cls) throw new AppError('INTERNAL');
  if (batchIds.length) {
    await db.insert(classBatches).values(batchIds.map((batchId) => ({ classId: cls.id, batchId, orgId: ctx.orgId })));
  }
  await sendBotNow(cls, input.meetingUrl);
  await track(ctx, 'recording.record_by_link', { classId: cls.id });
  return { classId: cls.id };
}

/** "Send the bot now" (or "Try again") for an existing class. */
export async function sendBotToClass(ctx: TeacherContext, input: { classId: string; meetingUrl: string }) {
  requireFeature(ctx, 'recording');
  const cls = await loadTeacherClass(ctx, input.classId);
  const rec = await sendBotNow(cls, input.meetingUrl);
  await track(ctx, 'recording.bot_sent', { classId: cls.id });
  return { recordingId: rec.id };
}
