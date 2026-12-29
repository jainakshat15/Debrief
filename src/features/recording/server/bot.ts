import 'server-only';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { classes, organizations, recordings, users, type RecordingStatusChange } from '@/db/schema';
import { getDb, inOrg } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { AppError, isAppError } from '@/lib/errors';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import { enqueue } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { botUnavailable, getRecall, isSupportedMeetingUrl, recallEnabled } from '@/lib/recall';
import { setClassStatus, type ClassRow } from './classes';
import {
  RECALL_SCHEDULE_WINDOW_MS,
  botJoinAt,
  isRecordingTerminal,
} from './status-machine';

export type RecordingRow = typeof recordings.$inferSelect;

/** Statuses of a bot that is still scheduled or in the meeting. */
const ACTIVE_BOT_STATUSES = ['pending', 'joining', 'waiting_room', 'recording'] as const;

/** The bot recording that is still pending/in the meeting for a class, if any. */
export async function activeBotRecording(orgId: string, classId: string): Promise<RecordingRow | null> {
  const [row] = await getDb()
    .select()
    .from(recordings)
    .where(
      inOrg(
        recordings,
        orgId,
        eq(recordings.classId, classId),
        eq(recordings.provider, 'recall'),
        inArray(recordings.status, [...ACTIVE_BOT_STATUSES]),
      ),
    )
    .orderBy(desc(recordings.createdAt))
    .limit(1);
  return row ?? null;
}

/** Display name of the bot: the workspace setting, else "<Workspace> Notetaker" / env default. */
export async function botNameFor(orgId: string, teacherId: string): Promise<string> {
  const db = getDb();
  const [org] = await db
    .select({ type: organizations.type, name: organizations.name, settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  if (org?.settings.botName) return org.settings.botName.slice(0, 100);
  if (org?.type === 'institute') return `${org.name} Notetaker`.slice(0, 100);
  const [teacher] = await db.select({ name: users.name }).from(users).where(eq(users.id, teacherId)).limit(1);
  const first = teacher?.name.split(/\s+/)[0];
  return first ? `${first}'s Notetaker (Debrief)` : getEnv().recall.botName;
}

function history(code: string, subCode: string | null = null): RecordingStatusChange {
  return { code, subCode, at: new Date().toISOString() };
}

async function createBot(cls: ClassRow, meetingUrl: string, joinAt: Date | null, source: 'bot' | 'link') {
  const db = getDb();
  const botName = await botNameFor(cls.orgId, cls.teacherId);
  const [teacher] = await db.select({ name: users.name }).from(users).where(eq(users.id, cls.teacherId)).limit(1);
  const [rec] = await db
    .insert(recordings)
    .values({
      orgId: cls.orgId,
      classId: cls.id,
      source,
      provider: 'recall',
      status: 'pending',
      botName,
      joinAt,
      meetingUrl,
      statusHistory: [history('scheduled')],
    })
    .returning();
  if (!rec) throw new AppError('INTERNAL', { message: 'Could not create the recording.' });
  try {
    const bot = await getRecall().createBot({
      meetingUrl,
      botName,
      joinAt,
      metadata: {
        orgId: cls.orgId,
        teacherId: cls.teacherId,
        classId: cls.id,
        recordingId: rec.id,
        teacherName: teacher?.name ?? 'Teacher',
      },
      automaticLeave: { waitingRoomTimeoutSec: 600, nooneJoinedTimeoutSec: 900 },
    });
    if (getEnv().recall.provider === 'fake') {
      // The in-memory fake restarts its id counter with the process; forget stale ids from an earlier run.
      // (Real Recall bot ids are UUIDs and never repeat.)
      await db
        .update(recordings)
        .set({ recallBotId: null })
        .where(and(eq(recordings.recallBotId, bot.id), ne(recordings.id, rec.id)));
    }
    await db
      .update(recordings)
      .set({ recallBotId: bot.id, lastSyncedAt: new Date() })
      .where(eq(recordings.id, rec.id));
    // Backstop poll in case a webhook never arrives (and the driver of the fake provider's lifecycle).
    await enqueueBotSync({ ...rec, recallBotId: bot.id }, joinAt ?? new Date());
    return { ...rec, recallBotId: bot.id };
  } catch (error) {
    // Keep the row as a visible failure (with a retry) instead of losing it.
    const message = isAppError(error) ? error.message : 'Could not send the recording bot.';
    await db
      .update(recordings)
      .set({
        status: 'failed',
        failureCode: 'create_failed',
        failureMessage: message,
        statusHistory: [...rec.statusHistory, history('create_failed')],
      })
      .where(eq(recordings.id, rec.id));
    throw error;
  }
}

/** Queues a poll of the bot (dedupe per bot and second). */
export async function enqueueBotSync(rec: Pick<RecordingRow, 'id' | 'orgId' | 'recallBotId'>, at: Date) {
  if (!rec.recallBotId) return;
  const [cls] = await getDb()
    .select({ teacherId: classes.teacherId })
    .from(classes)
    .innerJoin(recordings, eq(recordings.classId, classes.id))
    .where(eq(recordings.id, rec.id))
    .limit(1);
  // One poll per bot and second: a running poll can queue the next one a few seconds later.
  const slot = Math.floor(at.getTime() / 1000);
  await enqueue(
    'recording.sync-bot',
    { recordingId: rec.id },
    {
      runAt: at,
      dedupeKey: `recording.sync:${rec.id}:${slot}`,
      orgId: rec.orgId,
      teacherId: cls?.teacherId ?? null,
      maxAttempts: 4,
    },
  );
}

async function removeBot(rec: RecordingRow, reason: string) {
  const db = getDb();
  // Without a Recall key we can't reach the bot any more; just forget it.
  if (rec.recallBotId && recallEnabled()) {
    const recall = getRecall();
    const joinSoon =
      rec.status !== 'pending' ||
      !rec.joinAt ||
      rec.joinAt.getTime() - Date.now() < RECALL_SCHEDULE_WINDOW_MS;
    try {
      if (joinSoon) await recall.leaveCall(rec.recallBotId);
      else await recall.deleteBot(rec.recallBotId);
    } catch (error) {
      // A bot that is already gone or past the point of deleting is fine to forget; anything else retries.
      if (!(isAppError(error) && error.retryable === false)) throw error;
      logger.info({ recordingId: rec.id, reason }, 'recording: bot removal not possible, ignoring');
      if (rec.status === 'pending') {
        try {
          await recall.leaveCall(rec.recallBotId);
        } catch {
          // already gone
        }
      }
    }
  }
  await db
    .update(recordings)
    .set({
      status: 'deleted',
      statusHistory: [...rec.statusHistory, history(reason)],
    })
    .where(eq(recordings.id, rec.id));
}

export type ScheduleOutcome =
  | 'created'
  | 'updated'
  | 'recreated'
  | 'removed'
  | 'unchanged'
  | 'skipped';

/**
 * Brings the class's scheduled bot in line with the class (idempotent; run by `recording.schedule-bot`):
 * - scheduled class with a supported meeting link and `recordingSource = 'bot'` → a bot joins `BOT_LEAD_MS` early;
 * - time or link changed → update the bot (Recall only allows that > 10 min ahead), otherwise delete + create;
 * - cancelled / link removed / not recorded / feature off → remove the bot.
 */
export async function reconcileScheduledBot(classId: string): Promise<ScheduleOutcome> {
  const db = getDb();
  const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
  if (!cls) return 'skipped';
  const existing = await activeBotRecording(cls.orgId, cls.id);
  const featureOn = await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'recording');
  const now = Date.now();
  const endsAt = cls.startsAt.getTime() + cls.durationMin * 60_000;
  const wanted =
    recallEnabled() &&
    featureOn &&
    cls.status === 'scheduled' &&
    cls.recordingSource === 'bot' &&
    !!cls.meetingUrl &&
    isSupportedMeetingUrl(cls.meetingUrl) &&
    endsAt > now;

  if (!wanted) {
    if (existing && existing.status === 'pending') {
      await removeBot(existing, cls.status === 'cancelled' ? 'class_cancelled' : 'not_recorded');
      return 'removed';
    }
    return 'skipped';
  }

  const meetingUrl = cls.meetingUrl as string;
  const joinAt = botJoinAt(cls.startsAt);
  const effectiveJoin = joinAt.getTime() > now ? joinAt : null;
  if (!existing) {
    await createBot(cls, meetingUrl, effectiveJoin, 'bot');
    return 'created';
  }
  if (existing.status !== 'pending') return 'unchanged';
  const sameUrl = existing.meetingUrl === meetingUrl;
  // A join time already in the past means "join now": nothing to move — unless the bot is still waiting for a later
  // time (the class was started early with "Start class now"), then it must be replaced by one that joins now.
  const sameTime =
    effectiveJoin === null
      ? !existing.joinAt || existing.joinAt.getTime() <= now
      : existing.joinAt?.getTime() === effectiveJoin.getTime();
  if (sameUrl && sameTime) return 'unchanged';

  const farEnough =
    effectiveJoin !== null &&
    effectiveJoin.getTime() - now > RECALL_SCHEDULE_WINDOW_MS &&
    (existing.joinAt?.getTime() ?? 0) - now > RECALL_SCHEDULE_WINDOW_MS;
  if (existing.recallBotId && farEnough) {
    try {
      await getRecall().updateBot(existing.recallBotId, {
        meetingUrl,
        ...(effectiveJoin ? { joinAt: effectiveJoin } : {}),
      });
      await db
        .update(recordings)
        .set({
          meetingUrl,
          joinAt: effectiveJoin,
          statusHistory: [...existing.statusHistory, history('rescheduled')],
        })
        .where(eq(recordings.id, existing.id));
      await enqueueBotSync(existing, effectiveJoin ?? new Date());
      return 'updated';
    } catch (error) {
      if (!(isAppError(error) && error.retryable === false)) throw error;
      // fall through to delete + create
    }
  }
  await removeBot(existing, 'rescheduled');
  await createBot(cls, meetingUrl, effectiveJoin, 'bot');
  return 'recreated';
}

/**
 * Re-checks every pending (scheduled, not yet joined) Recall bot in scope and removes the ones that are no longer
 * wanted (`reconcileScheduledBot`): recording off for the class's teacher, teacher without access, class cancelled.
 * Bots that are still wanted are left alone. Only pending bots whose class owner lost recording are reconciled, so a
 * sweep is cheap.
 */
export async function sweepPendingBots(scope: { orgId?: string; teacherId?: string }): Promise<{ removed: number }> {
  const db = getDb();
  const pending = await db
    .select({ classId: classes.id, orgId: classes.orgId, teacherId: classes.teacherId, classStatus: classes.status })
    .from(recordings)
    .innerJoin(classes, eq(classes.id, recordings.classId))
    .where(
      and(
        eq(recordings.provider, 'recall'),
        eq(recordings.status, 'pending'),
        scope.orgId ? eq(recordings.orgId, scope.orgId) : undefined,
        scope.teacherId ? eq(classes.teacherId, scope.teacherId) : undefined,
      ),
    )
    .limit(1000);
  const onFor = new Map<string, Promise<boolean>>();
  let removed = 0;
  for (const p of pending) {
    const key = `${p.teacherId}|${p.orgId}`;
    let on = onFor.get(key);
    if (!on) {
      on = isFeatureEnabledFor({ teacherId: p.teacherId, orgId: p.orgId }, 'recording');
      onFor.set(key, on);
    }
    if (recallEnabled() && (await on) && p.classStatus === 'scheduled') continue;
    if ((await reconcileScheduledBot(p.classId)) === 'removed') removed += 1;
  }
  return { removed };
}

/** "Send the bot now" / "Try again": an ad-hoc bot joins `meetingUrl` (or the class link) straight away. */
export async function sendBotNow(cls: ClassRow, meetingUrl: string) {
  if (!recallEnabled()) throw botUnavailable();
  if (!isSupportedMeetingUrl(meetingUrl)) {
    throw new AppError('VALIDATION', {
      message: 'Use a Zoom, Google Meet, Microsoft Teams or Webex link.',
      fieldErrors: { meetingUrl: ['Use a Zoom, Google Meet, Microsoft Teams or Webex link.'] },
    });
  }
  if (cls.status === 'cancelled') throw new AppError('CONFLICT', { message: 'This class was cancelled.' });
  const existing = await activeBotRecording(cls.orgId, cls.id);
  if (existing && existing.status !== 'pending') {
    throw new AppError('CONFLICT', { message: 'The bot is already in this meeting.' });
  }
  if (existing) await removeBot(existing, 'sent_now');
  const rec = await createBot(cls, meetingUrl, null, cls.recordingSource === 'bot' ? 'bot' : 'link');
  const db = getDb();
  await db
    .update(classes)
    .set({ meetingUrl: cls.meetingUrl ?? meetingUrl, recordingSource: cls.recordingSource ?? 'link' })
    .where(and(eq(classes.id, cls.id), eq(classes.orgId, cls.orgId)));
  await setClassStatus({ orgId: cls.orgId, classId: cls.id }, 'bot_joining', { failureReason: null });
  return rec;
}

/** Stops the bot that is in the meeting (it leaves and the recording is processed). */
export async function stopBot(cls: ClassRow) {
  if (!recallEnabled()) throw botUnavailable();
  const existing = await activeBotRecording(cls.orgId, cls.id);
  if (!existing?.recallBotId || existing.status === 'pending') {
    throw new AppError('CONFLICT', { message: 'There is no bot in this meeting.' });
  }
  await getRecall().leaveCall(existing.recallBotId);
  await enqueueBotSync(existing, new Date(Date.now() + 5_000));
}

export { isRecordingTerminal };
