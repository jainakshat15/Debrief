import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { classes, recordings, users } from '@/db/schema';
import { createRecordedClass, listClasses } from '@/features/scheduling';
import type { TeacherContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { getDb } from '@/lib/db';
import { createTextFile, getFile, startUpload } from '@/lib/drive';
import { AppError, conflict, isAppError, notFound } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features/engine';
import { enqueue } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { detectMeetingPlatform } from '@/lib/recall/meeting-url';
import { track } from '@/lib/usage';
import type { ExtensionRecordingInput, ExtensionUploadInput } from '../schemas';
import { activeBotRecording } from './bot';
import { loadTeacherClass, setClassStatus, type ClassRow } from './classes';
import { driveStatus, ensureFolder, withDrive, type DriveStatus } from './drive';
import { finishProcessing, storeRecordingData } from './lifecycle';
import { buildParticipantStats } from './participants';
import { currentRecording } from './queries';

/**
 * The class recorder (Chrome extension, `extension/`). It uses the teacher's normal website session, asks for an
 * upload link when a class ends, sends the video straight to the teacher's Google Drive, then reports who spoke when.
 */

export interface ExtensionSession {
  user: { name: string; email: string };
  workspace: string;
  /** Class recording is on for this teacher in the active workspace. */
  recording: boolean;
  drive: DriveStatus;
  /** Classes around now, so the recording can be attached to the right one. */
  classes: { id: string; title: string; startsAt: string; durationMin: number; meetingUrl: string | null; batches: string[] }[];
}

const HOUR = 3600_000;

export async function extensionSession(ctx: TeacherContext): Promise<ExtensionSession> {
  const on = isEnabled(ctx, 'recording');
  const now = Date.now();
  const [[user], drive, near] = await Promise.all([
    getDb().select({ name: users.name, email: users.email }).from(users).where(eq(users.id, ctx.userId)).limit(1),
    driveStatus(ctx.userId),
    on ? listClasses(ctx, { from: new Date(now - 12 * HOUR), to: new Date(now + 12 * HOUR), limit: 50 }) : [],
  ]);
  return {
    user: { name: user?.name ?? '', email: user?.email ?? '' },
    workspace: ctx.org.name,
    recording: on,
    drive,
    classes: near
      .filter((c) => c.status === 'scheduled' || c.status === 'failed')
      .map((c) => ({
        id: c.id,
        title: c.title,
        startsAt: c.startsAt.toISOString(),
        durationMin: c.durationMin,
        meetingUrl: c.meetingUrl,
        batches: c.batches.map((b) => b.name),
      })),
  };
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function fileBase(title: string, startedAt: Date, timeZone: string) {
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone }).format(startedAt).replace(':', '.');
  return `${safeName(title) || 'Class'} - ${formatDate(startedAt, { timeZone })} ${time}`;
}

const defaultTitle = (startedAt: Date, timeZone: string) => `Class on ${formatDate(startedAt, { timeZone })}`;

/** Step 1 when a class ends: a one-time upload link into the teacher's folder. Nothing is stored on our side yet. */
export async function startExtensionUpload(ctx: TeacherContext, input: ExtensionUploadInput) {
  requireFeature(ctx, 'recording');
  if (input.classId) await loadTeacherClass(ctx, input.classId);
  const folder = await ensureFolder(ctx.userId);
  const startedAt = new Date(input.startedAt);
  const uploadUrl = await withDrive(ctx.userId, (token) =>
    startUpload(token, {
      name: `${fileBase(input.title || defaultTitle(startedAt, ctx.timeZone), startedAt, ctx.timeZone)}.webm`,
      folderId: folder.id,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      appProperties: { debriefRecording: input.clientId },
    }),
  );
  return { uploadUrl, folder: folder.name };
}

async function existingRecording(ctx: TeacherContext, clientId: string) {
  const [row] = await getDb()
    .select()
    .from(recordings)
    .where(and(eq(recordings.driveOwnerId, ctx.userId), eq(recordings.clientId, clientId)))
    .limit(1);
  return row ?? null;
}

async function targetClass(ctx: TeacherContext, input: ExtensionRecordingInput, startedAt: Date): Promise<ClassRow> {
  if (!input.classId) {
    return createRecordedClass(ctx, {
      title: input.title || defaultTitle(startedAt, ctx.timeZone),
      batchIds: [],
      startsAt: startedAt,
      durationMin: Math.min(600, Math.max(5, Math.round(input.durationMs / 60_000))),
      meetingUrl: input.meetingUrl,
      recordingSource: 'extension',
    });
  }
  const cls = await loadTeacherClass(ctx, input.classId);
  if (cls.status === 'cancelled') throw conflict('This class was cancelled.');
  const bot = await activeBotRecording(ctx.orgId, cls.id);
  if (bot && bot.status !== 'pending') throw conflict('The bot is recording this class.');
  if (bot) {
    await enqueue('recording.schedule-bot', { classId: cls.id }, { orgId: cls.orgId, teacherId: cls.teacherId, delayMs: 1000 });
  }
  return cls;
}

/**
 * Step 2: the video is in Drive. Checks it is the file we gave the upload link for, then stores the recording with
 * its speaker timeline. Safe to call again with the same `clientId` (the recorder retries after a lost connection).
 */
export async function completeExtensionRecording(ctx: TeacherContext, input: ExtensionRecordingInput) {
  requireFeature(ctx, 'recording');
  const before = await existingRecording(ctx, input.clientId);
  // Still "processing" means an earlier call stopped half-way: finish that one.
  if (before && before.status !== 'processing') return { classId: before.classId, recordingId: before.id };

  const file = await withDrive(ctx.userId, (token) => getFile(token, input.driveFileId));
  if (file.trashed || file.appProperties?.debriefRecording !== input.clientId) throw notFound('Recording');

  const startedAt = new Date(input.startedAt);
  const durationSec = input.durationMs / 1000;
  const cls = before ? await loadTeacherClass(ctx, before.classId) : await targetClass(ctx, input, startedAt);
  const db = getDb();
  const ref = { orgId: cls.orgId, classId: cls.id };
  const values = {
      ...ref,
      source: 'extension' as const,
      provider: 'drive',
      status: 'processing',
      // No speech-to-text for these recordings yet: "pending" lets a later transcriber pick them up.
      transcriptStatus: 'pending',
      driveFileId: file.id,
      driveOwnerId: ctx.userId,
      driveMimeType: file.mimeType,
      driveSizeBytes: Number(file.size ?? 0),
      clientId: input.clientId,
      meetingUrl: input.meetingUrl,
      sourceFilename: file.name,
      startedAt,
      endedAt: new Date(startedAt.getTime() + input.durationMs),
      durationSec: Math.round(durationSec),
      statusHistory: [{ code: 'uploaded', subCode: null, at: new Date().toISOString() }],
    } satisfies typeof recordings.$inferInsert;
  const rec = before ?? (await db.insert(recordings).values(values).onConflictDoNothing().returning())[0];
  if (!rec) {
    const other = await existingRecording(ctx, input.clientId);
    if (!other) throw new AppError('INTERNAL');
    return { classId: other.classId, recordingId: other.id };
  }

  const person = (i: number) => ({ id: String(i), name: input.participants[i]?.name ?? null, is_host: input.participants[i]?.isSelf ?? false });
  const clamp = (ms: number) => Math.min(durationSec, Math.max(0, ms / 1000));
  const turns = input.turns
    .filter((t) => t.speaker < input.participants.length && t.endMs > t.startMs)
    .map((t) => ({ speakerExternalId: String(t.speaker), startSec: clamp(t.startMs), endSec: clamp(t.endMs) }));
  const stamp = (sec: number) => ({ relative: sec, absolute: new Date(startedAt.getTime() + sec * 1000).toISOString() });
  const stats = buildParticipantStats({
    participants: input.participants.map((_, i) => person(i)),
    events: input.participants.flatMap((p, i) => [
      { participant: person(i), action: 'join', timestamp: stamp(clamp(p.joinedMs)) },
      { participant: person(i), action: 'leave', timestamp: stamp(clamp(p.leftMs)) },
    ]),
    speakerTimeline: turns.map((t) => ({
      participant: person(Number(t.speakerExternalId)),
      start_timestamp: stamp(t.startSec),
      end_timestamp: stamp(t.endSec),
    })),
    segments: [],
    endSec: durationSec,
  });
  await storeRecordingData(rec, stats, [], startedAt, turns);
  // One current recording per class: this one replaces what was there.
  const old = await db
    .select({ id: recordings.id })
    .from(recordings)
    .where(and(eq(recordings.classId, cls.id), inArray(recordings.status, ['done', 'failed'])));
  if (old.length) await db.update(recordings).set({ status: 'deleted' }).where(inArray(recordings.id, old.map((o) => o.id)));
  await db.update(recordings).set({ status: 'done', importedAt: new Date() }).where(eq(recordings.id, rec.id));
  await db.update(classes).set({ recordingSource: 'extension' }).where(and(eq(classes.id, cls.id), eq(classes.orgId, cls.orgId)));
  await finishProcessing(rec);
  await saveSpeakersFile(ctx, file.name, input).catch((error: unknown) => {
    // Only a convenience copy in Drive; Debrief keeps the timeline itself.
    logger.warn({ recordingId: rec.id, err: isAppError(error) ? error.message : String(error) }, 'drive: speakers file failed');
  });
  await track(ctx, 'recording.extension', { classId: cls.id, platform: input.meetingUrl ? detectMeetingPlatform(input.meetingUrl) : null });
  return { classId: cls.id, recordingId: rec.id };
}

const clock = (ms: number) => {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};

/** "… - who spoke.txt" next to the video. */
async function saveSpeakersFile(ctx: TeacherContext, videoName: string, input: ExtensionRecordingInput) {
  if (!input.turns.length) return;
  const lines = [...input.turns]
    .sort((a, b) => a.startMs - b.startMs)
    .map((t) => `${clock(t.startMs)} --> ${clock(t.endMs)}  ${input.participants[t.speaker]?.name ?? 'Unknown'}`);
  const folder = await ensureFolder(ctx.userId);
  await withDrive(ctx.userId, (token) =>
    createTextFile(token, {
      name: `${videoName.replace(/\.webm$/, '')} - who spoke.txt`,
      folderId: folder.id,
      mimeType: 'text/plain',
      content: `Who spoke when\n\n${lines.join('\n')}\n`,
    }),
  );
}

/** Lets students watch a class that has no summary to share, or takes it back. */
export async function shareRecording(ctx: TeacherContext, input: { classId: string; shared: boolean }) {
  requireFeature(ctx, 'recording');
  const cls = await loadTeacherClass(ctx, input.classId);
  const rec = await currentRecording(ctx.orgId, cls.id);
  if (!rec || rec.status !== 'done') throw conflict('There is no finished recording to share yet.');
  if (input.shared && cls.status !== 'ready') {
    const moved = await setClassStatus({ orgId: cls.orgId, classId: cls.id }, 'ready', { reviewedAt: new Date() });
    if (!moved) throw conflict('This class can’t be shared right now.');
  }
  await getDb()
    .update(classes)
    .set({ sections: { ...cls.sections, recording: input.shared, recordingShared: input.shared } })
    .where(and(eq(classes.id, cls.id), eq(classes.orgId, cls.orgId)));
  await track(ctx, input.shared ? 'recording.shared' : 'recording.unshared', { classId: cls.id });
  return { shared: input.shared };
}
