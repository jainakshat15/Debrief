import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull, ne, or } from 'drizzle-orm';
import {
  classes,
  participants,
  recorderInstalls,
  recordings,
  speakerTurns,
  transcriptSegments,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { conflict, notFound } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { getFileRow, getSignedDownloadUrl } from '@/lib/storage';
import { track } from '@/lib/usage';
import type { DesktopTranscriptInput } from '../schemas';
import { linesBySpeaker } from '../speakers';
import { withDrive } from './drive';
import { getFile } from '@/lib/drive';

/**
 * The desktop app turns recordings into text on the teacher's own computer. It asks what is waiting, gets the video
 * straight from where it is stored (it never passes through our server), and sends back words with their times.
 */

const LIST = 20;

/** The teacher's finished recordings without a transcript, newest first. */
export async function recordingsToTranscribe(ctx: TeacherContext) {
  requireFeature(ctx, 'recording');
  const rows = await getDb()
    .select({
      id: recordings.id,
      orgId: recordings.orgId,
      classId: recordings.classId,
      title: classes.title,
      durationSec: recordings.durationSec,
      startedAt: recordings.startedAt,
    })
    .from(recordings)
    .innerJoin(classes, eq(classes.id, recordings.classId))
    .where(
      and(
        eq(recordings.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        eq(recordings.status, 'done'),
        eq(recordings.transcriptStatus, 'pending'),
        inArray(recordings.source, ['extension', 'upload']),
        or(
          and(isNotNull(recordings.driveFileId), eq(recordings.driveOwnerId, ctx.userId)),
          isNotNull(recordings.mediaFileId),
        ),
      ),
    )
    .orderBy(desc(recordings.createdAt))
    .limit(LIST);
  return {
    userId: ctx.userId,
    recordings: rows.map((r) => ({ ...r, startedAt: r.startedAt?.toISOString() ?? null })),
  };
}

async function ownRecording(ctx: TeacherContext, id: string) {
  requireFeature(ctx, 'recording');
  const [row] = await getDb()
    .select({ rec: recordings })
    .from(recordings)
    .innerJoin(classes, eq(classes.id, recordings.classId))
    .where(
      and(
        eq(recordings.id, id),
        eq(recordings.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        ne(recordings.status, 'deleted'),
      ),
    )
    .limit(1);
  if (!row) throw notFound('Recording');
  return row.rec;
}

/** Where the app downloads the video from. The Drive token is the teacher's own and only opens files Debrief made. */
export async function recordingSource(ctx: TeacherContext, id: string) {
  const rec = await ownRecording(ctx, id);
  if (rec.transcriptStatus === 'done') return { done: true as const };
  if (rec.status !== 'done') throw conflict('This recording isn’t ready yet.');
  if (rec.driveFileId && rec.driveOwnerId === ctx.userId) {
    const fileId = rec.driveFileId;
    return withDrive(ctx.userId, async (token) => {
      const file = await getFile(token, fileId);
      if (file.trashed) throw notFound('Recording');
      return {
        done: false as const,
        url: `${getEnv().drive?.apiBaseUrl ?? 'https://www.googleapis.com'}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        token,
        sizeBytes: Number(file.size ?? rec.driveSizeBytes ?? 0),
      };
    });
  }
  const file = rec.mediaFileId ? await getFileRow(rec.mediaFileId) : null;
  if (!file || file.status !== 'ready') throw notFound('Recording');
  const url = await getSignedDownloadUrl({
    key: file.storageKey,
    filename: file.filename,
    disposition: 'attachment',
  });
  return {
    done: false as const,
    url: new URL(url, getEnv().appUrl).toString(),
    token: null,
    sizeBytes: file.sizeBytes,
  };
}

/** Stores the text with who said it. Safe to send again: a recording that already has a transcript keeps it. */
export async function saveDesktopTranscript(ctx: TeacherContext, id: string, input: DesktopTranscriptInput) {
  const rec = await ownRecording(ctx, id);
  if (rec.transcriptStatus === 'done') return { classId: rec.classId, saved: false };
  if (rec.status !== 'done') throw conflict('This recording isn’t ready yet.');
  const db = getDb();
  const [turns, people] = await Promise.all([
    db
      .select({
        participantId: speakerTurns.participantId,
        startSec: speakerTurns.startSec,
        endSec: speakerTurns.endSec,
      })
      .from(speakerTurns)
      .where(eq(speakerTurns.recordingId, rec.id))
      .orderBy(asc(speakerTurns.startSec)),
    db
      .select({ id: participants.id, name: participants.name })
      .from(participants)
      .where(eq(participants.recordingId, rec.id)),
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const lines = linesBySpeaker(input.segments, turns);
  const saved = await withTransaction(async (tx) => {
    // Two computers can finish the same recording: the first one wins.
    const won = await tx
      .update(recordings)
      .set({
        transcriptStatus: 'done',
        language: input.language,
        ...(rec.durationSec ? {} : { durationSec: Math.round(input.durationSec) }),
      })
      .where(and(eq(recordings.id, rec.id), ne(recordings.transcriptStatus, 'done')))
      .returning({ id: recordings.id });
    if (!won.length) return false;
    for (let i = 0; i < lines.length; i += 500) {
      await tx.insert(transcriptSegments).values(
        lines.slice(i, i + 500).map((l, j) => ({
          ...l,
          orgId: rec.orgId,
          recordingId: rec.id,
          classId: rec.classId,
          seq: i + j,
          speakerName: (l.participantId && names.get(l.participantId)) || null,
        })),
      );
    }
    return true;
  });
  if (saved)
    await track(ctx, 'recording.transcribed_on_device', {
      classId: rec.classId,
      model: input.model,
      lines: lines.length,
    });
  return { classId: rec.classId, saved };
}

const HOUR = 3600_000;

/** Called when the Chrome extension talks to us; writes at most once an hour. Only its popup says the version. */
export async function noteRecorder(userId: string, said: string | null) {
  const seen = await recorderSeen(userId);
  const version = said ?? seen?.version ?? null;
  if (seen && seen.version === version && Date.now() - seen.lastSeenAt.getTime() < HOUR) return;
  const values = { version, lastSeenAt: new Date() };
  await getDb()
    .insert(recorderInstalls)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: recorderInstalls.userId, set: values });
}

export async function recorderSeen(userId: string) {
  const [row] = await getDb()
    .select()
    .from(recorderInstalls)
    .where(eq(recorderInstalls.userId, userId))
    .limit(1);
  return row ?? null;
}
