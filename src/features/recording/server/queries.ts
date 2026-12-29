import 'server-only';
import { and, asc, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import {
  classSummaries,
  classes,
  driveConnections,
  participants,
  recordings,
  speakerTurns,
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
  /** The video is in the teacher's Drive ("Open in Google Drive"). */
  driveUrl?: string;
  /** Why there is no video: the Google Drive it is in is no longer connected. */
  problem?: 'drive_disconnected';
}

export interface RecordingView {
  id: string;
  source: RecordingRow['source'];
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

/** One lane of "Who talked when": a speaker and the spans they talked (seconds into the recording). */
export interface SpeakerLane {
  key: string;
  name: string;
  role: 'teacher' | 'student' | 'guest';
  talkSec: number;
  turns: [number, number][];
}

/** Joins turns closer than `gapSec` so a lane stays light to render (pure). */
export function mergeTurns(turns: readonly [number, number][], gapSec = 1.5): [number, number][] {
  const sorted = [...turns].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s - last[1] <= gapSec) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/**
 * "Who talked when" lanes, teacher first then by talk time. From the speaker timeline (`speaker_turns`) when the
 * import had one, else from the transcript lines. People who never spoke get no lane.
 */
export async function loadSpeakerLanes(recordingId: string): Promise<SpeakerLane[]> {
  const db = getDb();
  const [people, turns] = await Promise.all([
    db.select().from(participants).where(eq(participants.recordingId, recordingId)),
    db
      .select({ participantId: speakerTurns.participantId, startSec: speakerTurns.startSec, endSec: speakerTurns.endSec })
      .from(speakerTurns)
      .where(eq(speakerTurns.recordingId, recordingId))
      .orderBy(asc(speakerTurns.startSec)),
  ]);
  const spans = new Map<string, { name: string; participantId: string | null; turns: [number, number][] }>();
  if (turns.length) {
    for (const t of turns) {
      const key = t.participantId ?? 'unknown';
      const p = people.find((x) => x.id === t.participantId);
      const lane = spans.get(key) ?? { name: p?.name ?? 'Speaker', participantId: t.participantId, turns: [] };
      lane.turns.push([t.startSec, t.endSec]);
      spans.set(key, lane);
    }
  } else {
    for (const s of await loadSegments(recordingId)) {
      const lane = spans.get(s.speakerKey) ?? {
        name: s.speaker,
        participantId: people.some((p) => p.id === s.speakerKey) ? s.speakerKey : null,
        turns: [],
      };
      lane.turns.push([s.startSec, Math.max(s.startSec + 1, s.endSec)]);
      spans.set(s.speakerKey, lane);
    }
  }
  const lanes: SpeakerLane[] = [...spans].map(([key, l]) => {
    const p = people.find((x) => x.id === l.participantId);
    const merged = mergeTurns(l.turns);
    return {
      key,
      name: l.name,
      role: p?.isHost ? 'teacher' : p?.studentId ? 'student' : 'guest',
      talkSec: Math.round(merged.reduce((n, [s, e]) => n + (e - s), 0)),
      turns: merged,
    };
  });
  return lanes.sort((a, b) => Number(b.role === 'teacher') - Number(a.role === 'teacher') || b.talkSec - a.talkSec);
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
  if (rec.driveFileId) {
    const [drive] = rec.driveOwnerId
      ? await getDb()
          .select({ status: driveConnections.status })
          .from(driveConnections)
          .where(eq(driveConnections.userId, rec.driveOwnerId))
          .limit(1)
      : [];
    const driveUrl = `https://drive.google.com/file/d/${encodeURIComponent(rec.driveFileId)}/view`;
    if (drive?.status !== 'active')
      return { src: null, mimeType: null, downloadUrl: null, driveUrl, problem: 'drive_disconnected' };
    return { src: `/api/recordings/${rec.id}/media`, mimeType: rec.driveMimeType, downloadUrl: null, driveUrl };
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
  lanes: SpeakerLane[];
  playback: PlaybackSource;
}

export async function getTeacherRecordingData(ctx: TeacherContext, classId: string): Promise<TeacherRecordingData> {
  requireFeature(ctx, 'recording');
  const cls = await loadTeacherClass(ctx, classId);
  const rec = await currentRecording(ctx.orgId, cls.id);
  if (!rec)
    return { cls, recording: null, segments: [], participants: [], lanes: [], playback: { src: null, mimeType: null, downloadUrl: null } };
  const done = rec.status === 'done';
  const [segments, people, lanes, playback] = await Promise.all([
    done ? loadSegments(rec.id) : Promise.resolve([]),
    done ? loadParticipants(rec.id) : Promise.resolve([]),
    done ? loadSpeakerLanes(rec.id) : Promise.resolve([]),
    done ? playbackFor(rec) : Promise.resolve({ src: null, mimeType: null, downloadUrl: null }),
  ]);
  return { cls, recording: toRecordingView(rec), segments, participants: people, lanes, playback };
}

/**
 * True when the student may watch: the class was reviewed (`ready`), the recording section is on, and — when the
 * class has a summary — it has been published to one of the student's batches.
 */
export async function isRecordingSharedWith(cls: ClassRow, batchIds: readonly string[]): Promise<boolean> {
  if (cls.status !== 'ready' || cls.sections?.recording === false) return false;
  if (cls.sections?.recordingShared) return true;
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
  return { cls, shared, recording: toRecordingView(rec), segments, playback: { ...playback, downloadUrl: null, driveUrl: undefined } };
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
