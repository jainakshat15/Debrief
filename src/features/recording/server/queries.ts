import 'server-only';
import { and, asc, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import {
  classSummaries,
  classes,
  participants,
  recordings,
  transcriptSegments,
} from '@/db/schema';
import type { StudentContext, TeacherContext } from '@/lib/context';
import { getDb, inOrg } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { isAppError } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { logger } from '@/lib/logger';
import { getRecall } from '@/lib/recall';
import { getFileRow } from '@/lib/storage';
import type { RecordingRow } from './bot';
import { loadStudentClass, loadTeacherClass, type ClassRow } from './classes';
import { isJoinFailure } from './status-machine';

/** Serializable shapes handed to client components. */
export interface SegmentView {
  id: string;
  seq: number;
  startSec: number;
  endSec: number;
  speaker: string;
  speakerKey: string;
  text: string;
}

export interface ParticipantView {
  id: string;
  name: string;
  isHost: boolean;
  presenceSec: number;
  talkSec: number;
  firstJoinedAt: string | null;
  studentId: string | null;
}

export interface PlaybackSource {
  /** A playable URL (our stored file or Recall's presigned mp4), or null for the transcript-driven player. */
  src: string | null;
  mimeType: string | null;
  /** Download link for the teacher (same as src for stored files). */
  downloadUrl: string | null;
}

export interface RecordingView {
  id: string;
  source: 'bot' | 'link' | 'upload';
  status: RecordingRow['status'];
  botName: string | null;
  joinAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationSec: number;
  meetingUrl: string | null;
  sourceFilename: string | null;
  failureMessage: string | null;
  joinFailure: boolean;
  transcriptStatus: RecordingRow['transcriptStatus'];
  history: { code: string; subCode: string | null; at: string }[];
}

/** The class's current recording: the newest that isn't deleted. */
export async function currentRecording(orgId: string, classId: string): Promise<RecordingRow | null> {
  const [row] = await getDb()
    .select()
    .from(recordings)
    .where(inOrg(recordings, orgId, eq(recordings.classId, classId), ne(recordings.status, 'deleted')))
    .orderBy(desc(recordings.createdAt))
    .limit(1);
  return row ?? null;
}

export function toRecordingView(rec: RecordingRow): RecordingView {
  return {
    id: rec.id,
    source: rec.source,
    status: rec.status,
    botName: rec.botName,
    joinAt: rec.joinAt?.toISOString() ?? null,
    startedAt: rec.startedAt?.toISOString() ?? null,
    endedAt: rec.endedAt?.toISOString() ?? null,
    durationSec: rec.durationSec ?? 0,
    meetingUrl: rec.meetingUrl,
    sourceFilename: rec.sourceFilename,
    failureMessage: rec.failureMessage,
    joinFailure: rec.status === 'failed' && isJoinFailure(rec.failureCode),
    transcriptStatus: rec.transcriptStatus,
    history: rec.statusHistory,
  };
}

export async function loadSegments(recordingId: string): Promise<SegmentView[]> {
  const rows = await getDb()
    .select()
    .from(transcriptSegments)
    .where(eq(transcriptSegments.recordingId, recordingId))
    .orderBy(asc(transcriptSegments.seq));
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq,
    startSec: r.startSec,
    endSec: r.endSec,
    speaker: r.speakerName ?? 'Speaker',
    speakerKey: r.participantId ?? r.speakerName ?? 'speaker',
    text: r.text,
  }));
}

export async function loadParticipants(recordingId: string): Promise<ParticipantView[]> {
  const rows = await getDb()
    .select()
    .from(participants)
    .where(eq(participants.recordingId, recordingId))
    .orderBy(desc(participants.talkSec));
  return rows.map((p) => ({
    id: p.id,
    name: p.name ?? 'Guest',
    isHost: p.isHost,
    presenceSec: p.presenceSec,
    talkSec: p.talkSec,
    firstJoinedAt: p.firstJoinedAt?.toISOString() ?? null,
    studentId: p.studentId,
  }));
}

/** Where the player gets its media. Never throws: a failing lookup falls back to the transcript player. */
export async function playbackFor(rec: RecordingRow): Promise<PlaybackSource> {
  if (rec.mediaFileId) {
    const file = await getFileRow(rec.mediaFileId);
    if (file && file.status === 'ready') {
      const url = `/api/files/${file.id}`;
      return { src: `${url}?disposition=inline`, mimeType: file.mimeType, downloadUrl: url };
    }
  }
  if (rec.provider === 'recall' && rec.recallRecordingId && getEnv().recall.provider === 'recall') {
    try {
      const recording = await getRecall().getRecording(rec.recallRecordingId);
      const url = recording.media_shortcuts?.video_mixed?.data?.download_url ?? null;
      if (url) return { src: url, mimeType: 'video/mp4', downloadUrl: url };
    } catch (error) {
      logger.warn({ recordingId: rec.id, err: isAppError(error) ? error.message : String(error) }, 'playback lookup failed');
    }
  }
  return { src: null, mimeType: null, downloadUrl: null };
}

export interface TeacherRecordingData {
  cls: ClassRow;
  recording: RecordingView | null;
  segments: SegmentView[];
  participants: ParticipantView[];
  playback: PlaybackSource;
}

export async function getTeacherRecordingData(ctx: TeacherContext, classId: string): Promise<TeacherRecordingData> {
  requireFeature(ctx, 'recording');
  const cls = await loadTeacherClass(ctx, classId);
  const rec = await currentRecording(ctx.orgId, cls.id);
  if (!rec) return { cls, recording: null, segments: [], participants: [], playback: { src: null, mimeType: null, downloadUrl: null } };
  const done = rec.status === 'done';
  const [segments, people, playback] = await Promise.all([
    done ? loadSegments(rec.id) : Promise.resolve([]),
    done ? loadParticipants(rec.id) : Promise.resolve([]),
    done ? playbackFor(rec) : Promise.resolve({ src: null, mimeType: null, downloadUrl: null }),
  ]);
  return { cls, recording: toRecordingView(rec), segments, participants: people, playback };
}

/**
 * True when the student may watch: the class was reviewed (`ready`), the recording section is on, and — when the
 * class has a summary — it has been published to one of the student's batches.
 */
export async function isRecordingSharedWith(cls: ClassRow, batchIds: readonly string[]): Promise<boolean> {
  if (cls.status !== 'ready' || cls.sections?.recording === false) return false;
  const [summary] = await getDb()
    .select({ publishedAt: classSummaries.publishedAt, audience: classSummaries.audienceBatchIds })
    .from(classSummaries)
    .where(eq(classSummaries.classId, cls.id))
    .limit(1);
  if (!summary) return true;
  if (!summary.publishedAt) return false;
  return summary.audience.length === 0 || summary.audience.some((b) => batchIds.includes(b));
}

export interface StudentRecordingData {
  cls: ClassRow;
  shared: boolean;
  recording: RecordingView | null;
  segments: SegmentView[];
  playback: PlaybackSource;
}

export async function getStudentRecordingData(ctx: StudentContext, classId: string): Promise<StudentRecordingData> {
  const { cls, batchIds } = await loadStudentClass(ctx, classId, 'recording');
  const shared = await isRecordingSharedWith(cls, batchIds);
  const rec = shared ? await currentRecording(cls.orgId, cls.id) : null;
  if (!rec || rec.status !== 'done') {
    return { cls, shared, recording: null, segments: [], playback: { src: null, mimeType: null, downloadUrl: null } };
  }
  const [segments, playback] = await Promise.all([loadSegments(rec.id), playbackFor(rec)]);
  return { cls, shared, recording: toRecordingView(rec), segments, playback: { ...playback, downloadUrl: null } };
}

/** Assistant: "what did I say about Dijkstra?" — transcript lines across the teacher's classes. */
export async function searchTranscripts(ctx: TeacherContext, query: string, limit = 12) {
  requireFeature(ctx, 'recording');
  const words = query
    .split(/\s+/)
    .map((w) => w.replace(/[%_\\]/g, ''))
    .filter((w) => w.length > 2)
    .slice(0, 5);
  if (words.length === 0) return [];
  const rows = await getDb()
    .select({
      classId: classes.id,
      classTitle: classes.title,
      startsAt: classes.startsAt,
      atSec: transcriptSegments.startSec,
      speaker: transcriptSegments.speakerName,
      text: transcriptSegments.text,
    })
    .from(transcriptSegments)
    .innerJoin(classes, eq(classes.id, transcriptSegments.classId))
    .innerJoin(recordings, eq(recordings.id, transcriptSegments.recordingId))
    .where(
      and(
        eq(transcriptSegments.orgId, ctx.orgId),
        eq(classes.teacherId, ctx.userId),
        ne(recordings.status, 'deleted'),
        or(...words.map((w) => ilike(transcriptSegments.text, `%${w}%`))),
      ),
    )
    .orderBy(desc(classes.startsAt), asc(transcriptSegments.startSec))
    .limit(limit);
  return rows.map((r) => ({ ...r, startsAt: r.startsAt.toISOString() }));
}

/** Assistant: status of the teacher's classes and recordings. */
export async function recordingStatusFor(ctx: TeacherContext, classIds: readonly string[]) {
  requireFeature(ctx, 'recording');
  if (classIds.length === 0) return [];
  return getDb()
    .select({ classId: recordings.classId, status: recordings.status, failure: recordings.failureMessage })
    .from(recordings)
    .where(inOrg(recordings, ctx.orgId, inArray(recordings.classId, [...classIds]), ne(recordings.status, 'deleted')));
}
