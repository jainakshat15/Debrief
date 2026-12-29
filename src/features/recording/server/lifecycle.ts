import 'server-only';
import { eq } from 'drizzle-orm';
import {
  classes,
  participants,
  recordings,
  speakerTurns,
  transcriptSegments,
  webhookEvents,
  type RecordingStatus,
  type RecordingStatusChange,
} from '@/db/schema';
import { getDb, withTransaction, type Tx } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { AppError, isAppError } from '@/lib/errors';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import { enqueue } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import {
  artifactStatusCode,
  getRecall,
  recallEnabled,
  parseRecallWebhook,
  transcriptToSegments,
  type RecallParticipant,
  type RecallParticipantEvent,
  type RecallSpeakerTimelineEntry,
  type RecallTranscriptEntry,
  type TranscriptSegment,
} from '@/lib/recall';
import { track } from '@/lib/usage';
import { enqueueBotSync, type RecordingRow } from './bot';
import { setClassStatus } from './classes';
import { buildParticipantStats, type ParticipantStats } from './participants';
import {
  botCodeEffect,
  canTransitionRecording,
  classStatusForRecording,
  failureMessageFor,
  isRecordingTerminal,
} from './status-machine';

/**
 * The recording lifecycle: applies Recall bot status changes (from webhooks or polling) and imports the media
 * once the bot is done. Everything here is idempotent: the same status change applied twice is a no-op.
 */

async function loadRecording(id: string): Promise<RecordingRow | null> {
  const [row] = await getDb().select().from(recordings).where(eq(recordings.id, id)).limit(1);
  return row ?? null;
}

async function classOf(rec: Pick<RecordingRow, 'classId'>) {
  const [cls] = await getDb().select().from(classes).where(eq(classes.id, rec.classId)).limit(1);
  return cls ?? null;
}

function seen(rec: RecordingRow, code: string, at: string): boolean {
  return rec.statusHistory.some((h) => h.code === code && h.at === at);
}

/** Teacher notification for a failed recording (sent after the status change commits). */
async function notifyFailure(rec: Pick<RecordingRow, 'classId'>, message: string) {
  const cls = await classOf(rec);
  if (!cls) return;
  await notify({
    feature: 'recording',
    type: 'recording.failed',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'teacher',
    userIds: [cls.teacherId],
    title: `We couldn't record "${cls.title}"`,
    body: recallEnabled() ? `${message} You can send the bot again or upload the recording.` : message,
    href: `/teach/classes/${cls.id}?tab=recording`,
    email: true,
  });
}

async function markFailedIn(tx: Tx, rec: RecordingRow, entry: RecordingStatusChange, message: string): Promise<boolean> {
  if (!canTransitionRecording(rec.status, 'failed')) return false;
  await tx
    .update(recordings)
    .set({
      status: 'failed',
      failureCode: entry.subCode ?? entry.code,
      failureMessage: message,
      statusHistory: [...rec.statusHistory, entry],
      lastSyncedAt: new Date(),
    })
    .where(eq(recordings.id, rec.id));
  await setClassStatus({ orgId: rec.orgId, classId: rec.classId }, 'failed', { failureReason: message }, tx);
  return true;
}

/** Marks a recording failed (its class too) and tells the teacher. */
async function markFailed(rec: RecordingRow, entry: RecordingStatusChange, message: string) {
  const failed = await withTransaction(async (tx) => {
    const [locked] = await tx.select().from(recordings).where(eq(recordings.id, rec.id)).for('update');
    return locked ? markFailedIn(tx, locked, entry, message) : false;
  });
  if (failed) await notifyFailure(rec, message);
}

type ApplyResult = 'applied' | 'duplicate' | 'ignored' | 'missing';
interface AfterCommit {
  failed?: string;
  importRecording?: boolean;
  startedRecording?: boolean;
}

const ms = (iso: string) => Date.parse(iso) || 0;

/** The status history shows the bot recorded (an `in_call_recording` change), whatever order it arrived in. */
function recordingEvidence(history: readonly RecordingStatusChange[]): RecordingStatusChange | undefined {
  return history.find((h) => {
    const e = botCodeEffect(h.code);
    return e.kind === 'status' && e.status === 'recording';
  });
}

/**
 * A recording marked failed only because the call ended (or `done` arrived) before we saw `in_call_recording` —
 * webhooks can arrive out of order. A real fatal error is not recoverable this way.
 */
function failedByOrder(rec: RecordingRow): boolean {
  return rec.status === 'failed' && !rec.statusHistory.some((h) => botCodeEffect(h.code).kind === 'fatal');
}

/**
 * Applies one bot status change. Webhooks for the same bot can be processed concurrently and out of order, so the
 * recording row is locked (`FOR UPDATE`) and status changes older than one already applied only go to history.
 */
export async function applyBotStatus(
  recordingId: string,
  change: { code: string; subCode: string | null; at: string },
): Promise<ApplyResult> {
  const code = change.code.startsWith('bot.') ? change.code.slice(4) : change.code;
  const entry: RecordingStatusChange = { code, subCode: change.subCode, at: change.at };
  const effect = botCodeEffect(code);
  if (effect.kind === 'ignore') return 'ignored';
  const after: AfterCommit = {};

  const result = await withTransaction(async (tx): Promise<ApplyResult> => {
    const [rec] = await tx.select().from(recordings).where(eq(recordings.id, recordingId)).for('update');
    if (!rec) return 'missing';
    if (seen(rec, code, change.at)) return 'duplicate';
    const now = new Date();
    const history = [...rec.statusHistory, entry].sort((a, b) => ms(a.at) - ms(b.at));
    const ref = { orgId: rec.orgId, classId: rec.classId };

    const setStatus = async (status: RecordingStatus, extra: Partial<RecordingRow> = {}) => {
      const move = canTransitionRecording(rec.status, status);
      await tx
        .update(recordings)
        .set({ ...(move ? { status } : {}), ...extra, statusHistory: history, lastSyncedAt: now })
        .where(eq(recordings.id, rec.id));
      if (move) {
        const classStatus = classStatusForRecording(status);
        if (classStatus) {
          await setClassStatus(ref, classStatus, status === 'processing' ? { endedAt: extra.endedAt ?? now } : {}, tx);
        }
      }
      return move;
    };

    switch (effect.kind) {
      case 'note': {
        await tx
          .update(recordings)
          .set({
            statusHistory: history,
            failureCode: change.subCode ?? code,
            failureMessage: failureMessageFor(change.subCode, code),
            lastSyncedAt: now,
          })
          .where(eq(recordings.id, rec.id));
        return 'applied';
      }
      case 'status': {
        // `in_call_recording` arriving after `call_ended`/`done` already failed the recording: it did record.
        if (effect.status === 'recording' && failedByOrder(rec)) {
          const ended = history.find((h) => botCodeEffect(h.code).kind === 'call_ended');
          await setStatus('processing', {
            startedAt: new Date(change.at),
            endedAt: ended ? new Date(ended.at) : now,
            failureCode: null,
            failureMessage: null,
          });
          if (history.some((h) => botCodeEffect(h.code).kind === 'done')) after.importRecording = true;
          return 'applied';
        }
        const newer = rec.statusHistory.some((h) => botCodeEffect(h.code).kind === 'status' && ms(h.at) > ms(change.at));
        if (newer) {
          await tx.update(recordings).set({ statusHistory: history }).where(eq(recordings.id, rec.id));
          return 'ignored';
        }
        const moved = await setStatus(
          effect.status,
          effect.status === 'recording' && !rec.startedAt ? { startedAt: new Date(change.at) } : {},
        );
        if (moved && effect.status === 'recording') after.startedRecording = true;
        return moved ? 'applied' : 'ignored';
      }
      case 'call_ended': {
        if (rec.startedAt || rec.status === 'recording') {
          await setStatus('processing', { endedAt: new Date(change.at) });
          return 'applied';
        }
        if (isRecordingTerminal(rec.status)) return 'ignored';
        const message = failureMessageFor(change.subCode, 'call_ended');
        if (await markFailedIn(tx, rec, entry, message)) after.failed = message;
        return 'applied';
      }
      case 'fatal': {
        if (rec.startedAt) {
          // Media is recovered up to the failure and `done` still fires.
          await tx.update(recordings).set({ statusHistory: history, lastSyncedAt: now }).where(eq(recordings.id, rec.id));
          return 'applied';
        }
        const message = failureMessageFor(change.subCode, 'fatal');
        if (await markFailedIn(tx, rec, entry, message)) after.failed = message;
        return 'applied';
      }
      case 'done': {
        if (!rec.startedAt && rec.status !== 'processing') {
          const evidence = recordingEvidence(history);
          if (evidence && failedByOrder(rec)) {
            // Out of order: the bot did record (history says so) — recover and import.
            await setStatus('processing', {
              startedAt: new Date(evidence.at),
              endedAt: rec.endedAt ?? new Date(change.at),
              failureCode: null,
              failureMessage: null,
            });
            after.importRecording = true;
            return 'applied';
          }
          if (rec.status === 'failed') {
            await tx.update(recordings).set({ statusHistory: history }).where(eq(recordings.id, rec.id));
            return 'applied';
          }
          const message = failureMessageFor(change.subCode, 'done');
          if (await markFailedIn(tx, rec, entry, message)) after.failed = message;
          return 'applied';
        }
        if (rec.status !== 'done') await setStatus('processing', rec.endedAt ? {} : { endedAt: new Date(change.at) });
        after.importRecording = true;
        return 'applied';
      }
    }
  });

  const rec = await loadRecording(recordingId);
  if (rec && after.failed) await notifyFailure(rec, after.failed);
  if (rec && after.importRecording) await enqueueImport(rec);
  if (rec && after.startedRecording) {
    const cls = await classOf(rec);
    if (cls) {
      await track(
        { kind: 'explicit', userId: cls.teacherId, orgId: cls.orgId, role: 'teacher', teacherId: cls.teacherId },
        'recording.bot_recording',
        { classId: cls.id },
      );
    }
  }
  return result;
}

async function enqueueImport(rec: RecordingRow) {
  const cls = await classOf(rec);
  await enqueue(
    'recording.import',
    { recordingId: rec.id },
    {
      dedupeKey: `recording.import:${rec.id}`,
      orgId: rec.orgId,
      teacherId: cls?.teacherId ?? null,
      maxAttempts: 20,
    },
  );
}

/** Processes a stored webhook (`recording.webhook` job). */
export async function processWebhookEvent(webhookEventId: string): Promise<{ handled: boolean; reason?: string }> {
  const db = getDb();
  const [row] = await db.select().from(webhookEvents).where(eq(webhookEvents.id, webhookEventId)).limit(1);
  if (!row) return { handled: false, reason: 'missing' };
  if (row.status === 'processed') return { handled: false, reason: 'already_processed' };

  const finish = async (status: 'processed' | 'ignored' | 'failed', error?: string) => {
    await db
      .update(webhookEvents)
      .set({ status, processedAt: new Date(), error: error ?? null })
      .where(eq(webhookEvents.id, row.id));
  };

  const event = parseRecallWebhook(row.payload);
  if (event.kind === 'unknown') {
    await finish('ignored');
    return { handled: false, reason: 'unknown_event' };
  }
  const botId = event.botId;
  const [rec] = botId
    ? await db.select().from(recordings).where(eq(recordings.recallBotId, botId)).limit(1)
    : [];
  if (!rec) {
    await finish('ignored', 'No recording for this bot');
    return { handled: false, reason: 'unknown_bot' };
  }
  // Tenant check: metadata (if any) must agree with the stored recording.
  const metaOrg = event.metadata.orgId;
  if (typeof metaOrg === 'string' && metaOrg !== rec.orgId) {
    await finish('ignored', 'Organisation mismatch');
    logger.warn({ webhookEventId, recordingId: rec.id }, 'recall webhook: org mismatch, ignored');
    return { handled: false, reason: 'org_mismatch' };
  }
  const cls = await classOf(rec);
  if (!cls || !(await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'recording'))) {
    await finish('ignored', 'Recording is off for this teacher');
    return { handled: false, reason: 'feature_off' };
  }

  if (event.kind === 'bot_status') {
    const at = event.updatedAt ?? row.receivedAt.toISOString();
    const result = await applyBotStatus(rec.id, { code: event.code, subCode: event.subCode, at });
    await finish(result === 'applied' || result === 'duplicate' ? 'processed' : 'ignored');
    return { handled: result === 'applied', reason: result };
  }

  // Artifact events: transcript / recording / participant_events / video_mixed …
  if (event.status === 'failed') {
    if (event.artifact === 'transcript') {
      await db.update(recordings).set({ transcriptStatus: 'failed' }).where(eq(recordings.id, rec.id));
    } else if (event.artifact === 'recording' || event.artifact === 'video_mixed') {
      await markFailed(
        rec,
        { code: event.event, subCode: event.subCode, at: event.updatedAt ?? new Date().toISOString() },
        'Recall could not process the recording.',
      );
    }
  } else if (event.status === 'done' && (event.artifact === 'transcript' || event.artifact === 'recording')) {
    if (rec.status === 'processing' || rec.startedAt) await enqueueImport(rec);
  } else if (event.status === 'processing' && event.artifact === 'transcript') {
    await db.update(recordings).set({ transcriptStatus: 'processing' }).where(eq(recordings.id, rec.id));
  }
  await finish('processed');
  return { handled: true, reason: event.event };
}

/**
 * Polls Recall for a bot and applies any status change we missed (webhook backstop; also drives the fake
 * provider's lifecycle in development). Re-queues itself until the bot is finished.
 */
export async function syncBot(recordingId: string): Promise<{ status: RecordingStatus | 'missing' }> {
  const rec = await loadRecording(recordingId);
  if (!rec?.recallBotId || !recallEnabled()) return { status: 'missing' };
  if (isRecordingTerminal(rec.status) && rec.status !== 'failed') return { status: rec.status };
  let bot;
  try {
    bot = await getRecall().getBot(rec.recallBotId);
  } catch (error) {
    if (isAppError(error) && error.retryable === false && /not found/i.test(error.message)) {
      await markFailed(
        rec,
        { code: 'bot_missing', subCode: null, at: new Date().toISOString() },
        'The recording bot is no longer available. Send it again or upload the recording.',
      );
      return { status: 'failed' };
    }
    throw error;
  }
  for (const change of bot.status_changes) {
    await applyBotStatus(rec.id, { code: change.code, subCode: change.sub_code ?? null, at: change.created_at });
  }
  const after = await loadRecording(rec.id);
  if (!after) return { status: 'missing' };
  // Keep polling until the bot reports `done` (then `recording.import` takes over).
  const botDone = after.statusHistory.some((h) => h.code === 'done');
  if (!isRecordingTerminal(after.status) && !botDone) {
    const fake = getEnv().recall.provider === 'fake';
    const delay = after.status === 'pending' ? 60_000 : fake ? 4_000 : after.status === 'processing' ? 2 * 60_000 : 5 * 60_000;
    const next =
      after.status === 'pending' && after.joinAt && after.joinAt.getTime() > Date.now()
        ? after.joinAt
        : new Date(Date.now() + delay);
    await enqueueBotSync(after, next);
  }
  return { status: after.status };
}

// ---------------------------------------------------------------- import

async function optionalDownload<T>(label: string, fn: () => Promise<T[]>): Promise<T[]> {
  try {
    return await fn();
  } catch (error) {
    logger.warn({ label, err: isAppError(error) ? error.message : String(error) }, 'recall import: optional download failed');
    return [];
  }
}

/** Writes participants and transcript segments of a recording (replacing any earlier import). */
export async function storeRecordingData(
  rec: Pick<RecordingRow, 'id' | 'orgId' | 'classId'>,
  stats: readonly ParticipantStats[],
  segments: readonly TranscriptSegment[],
  base: Date | null,
  turns: readonly SpeakerTurnInput[] = [],
) {
  await withTransaction(async (tx) => {
    await tx.delete(speakerTurns).where(eq(speakerTurns.recordingId, rec.id));
    await tx.delete(transcriptSegments).where(eq(transcriptSegments.recordingId, rec.id));
    await tx.delete(participants).where(eq(participants.recordingId, rec.id));
    const at = (sec: number | null) => (base && sec !== null ? new Date(base.getTime() + sec * 1000) : null);
    const inserted = stats.length
      ? await tx
          .insert(participants)
          .values(
            stats.map((s) => ({
              orgId: rec.orgId,
              recordingId: rec.id,
              classId: rec.classId,
              externalId: s.externalId,
              name: s.name,
              email: s.email,
              isHost: s.isHost,
              role: s.isHost ? ('host' as const) : ('guest' as const),
              platform: s.platform,
              firstJoinedAt: at(s.firstJoinedSec),
              lastLeftAt: at(s.lastLeftSec),
              presenceSec: s.presenceSec,
              talkSec: s.talkSec,
            })),
          )
          .returning({ id: participants.id, externalId: participants.externalId })
      : [];
    const idByExternal = new Map(inserted.map((p) => [p.externalId, p.id]));
    for (let i = 0; i < segments.length; i += 500) {
      const chunk = segments.slice(i, i + 500);
      await tx.insert(transcriptSegments).values(
        chunk.map((s) => ({
          orgId: rec.orgId,
          recordingId: rec.id,
          classId: rec.classId,
          seq: s.seq,
          participantId: idByExternal.get(s.speakerExternalId) ?? null,
          speakerName: s.speakerName,
          startSec: s.startSec,
          endSec: s.endSec,
          text: s.text,
        })),
      );
    }
    for (let i = 0; i < turns.length; i += 500) {
      await tx.insert(speakerTurns).values(
        turns.slice(i, i + 500).map((t) => ({
          orgId: rec.orgId,
          recordingId: rec.id,
          classId: rec.classId,
          participantId: idByExternal.get(t.speakerExternalId) ?? null,
          startSec: t.startSec,
          endSec: t.endSec,
        })),
      );
    }
  });
}

/** One speaking turn from Recall's speaker timeline. */
export interface SpeakerTurnInput {
  speakerExternalId: string;
  startSec: number;
  endSec: number;
}

/** Recall's speaker timeline → turns (entries without an end last until the next one starts). */
export function speakerTurnsFrom(timeline: readonly RecallSpeakerTimelineEntry[], endSec: number): SpeakerTurnInput[] {
  const sorted = [...timeline].sort((a, b) => a.start_timestamp.relative - b.start_timestamp.relative);
  return sorted
    .map((e, i) => {
      const start = Math.max(0, e.start_timestamp.relative);
      const next = sorted[i + 1]?.start_timestamp.relative ?? endSec;
      const end = e.end_timestamp?.relative ?? next;
      return { speakerExternalId: String(e.participant.id), startSec: start, endSec: Math.max(start, Math.min(end, endSec || end)) };
    })
    .filter((t) => t.endSec > t.startSec);
}

/** After a recording's data is stored: class → needs_review, follow-up jobs, teacher notification. */
export async function finishProcessing(rec: Pick<RecordingRow, 'id' | 'orgId' | 'classId'>) {
  const [cls] = await getDb().select().from(classes).where(eq(classes.id, rec.classId)).limit(1);
  if (!cls) return;
  const ref = { orgId: cls.orgId, classId: cls.id };
  if (cls.status === 'bot_joining' || cls.status === 'recording' || cls.status === 'scheduled' || cls.status === 'failed') {
    await setClassStatus(ref, 'processing');
  }
  await setClassStatus(ref, 'needs_review');
  const owner = { teacherId: cls.teacherId, orgId: cls.orgId };
  const opts = { orgId: cls.orgId, teacherId: cls.teacherId };
  // Usage for the admin dashboard: minutes recorded (bot or upload). Runs once per recording (import is idempotent).
  const [done] = await getDb().select({ durationSec: recordings.durationSec, source: recordings.source }).from(recordings).where(eq(recordings.id, rec.id)).limit(1);
  await track(
    { kind: 'explicit', userId: cls.teacherId, orgId: cls.orgId, role: 'teacher', teacherId: cls.teacherId },
    'recording.completed',
    { classId: cls.id, source: done?.source ?? null },
    { quantity: Math.max(1, Math.round((done?.durationSec ?? 0) / 60)) },
  );
  if (await isFeatureEnabledFor(owner, 'attendance')) {
    await enqueue('attendance.compute', { classId: cls.id }, { ...opts, dedupeKey: `attendance.compute:${rec.id}` });
  }
  const [line] = await getDb()
    .select({ id: transcriptSegments.id })
    .from(transcriptSegments)
    .where(eq(transcriptSegments.recordingId, rec.id))
    .limit(1);
  if (line && (await isFeatureEnabledFor(owner, 'summaries'))) {
    await enqueue('summaries.detect-topics', { classId: cls.id }, { ...opts, dedupeKey: `summaries.detect:${rec.id}` });
  }
  await notify({
    feature: 'recording',
    type: 'recording.ready',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'teacher',
    userIds: [cls.teacherId],
    title: `"${cls.title}" is ready to review`,
    body: `${line ? 'The recording and transcript are in' : 'The recording is in'}. Review the class before anything is shared with students.`,
    href: `/teach/classes/${cls.id}`,
    email: true,
  });
}

/** Imports a finished bot recording: transcript, participants, events (`recording.import`). */
export async function importBotRecording(recordingId: string): Promise<{ segments: number; participants: number }> {
  const rec = await loadRecording(recordingId);
  if (!rec?.recallBotId) throw new AppError('NOT_FOUND', { message: 'Recording not found.', retryable: false });
  if (rec.status === 'done' && rec.importedAt) return { segments: -1, participants: -1 };
  const recall = getRecall();
  const bot = await recall.getBot(rec.recallBotId);
  const recording = bot.recordings[0];
  if (!recording) {
    throw new AppError('EXTERNAL_SERVICE', { message: 'The recording is not available yet.', retryable: true });
  }
  const media = recording.media_shortcuts ?? null;
  const transcriptState = artifactStatusCode(media?.transcript?.status);
  const recordingState = artifactStatusCode(recording.status);
  if (recordingState === 'processing' || transcriptState === 'processing') {
    throw new AppError('EXTERNAL_SERVICE', { message: 'Recall is still processing the recording.', retryable: true });
  }

  let entries: RecallTranscriptEntry[] = [];
  const transcriptUrl = media?.transcript?.data?.download_url;
  if (transcriptUrl) entries = await recall.downloadTranscript(transcriptUrl);
  const pe = media?.participant_events?.data;
  const people: RecallParticipant[] = pe?.participants_download_url
    ? await optionalDownload('participants', () => recall.downloadParticipants(pe.participants_download_url as string))
    : [];
  const events: RecallParticipantEvent[] = pe?.participant_events_download_url
    ? await optionalDownload('events', () =>
        recall.downloadParticipantEvents(pe.participant_events_download_url as string),
      )
    : [];
  const timeline: RecallSpeakerTimelineEntry[] = pe?.speaker_timeline_download_url
    ? await optionalDownload('speaker_timeline', () =>
        recall.downloadSpeakerTimeline(pe.speaker_timeline_download_url as string),
      )
    : [];

  const segments = transcriptToSegments(entries);
  const started = recording.started_at ? new Date(recording.started_at) : rec.startedAt;
  const completed = recording.completed_at ? new Date(recording.completed_at) : rec.endedAt;
  const lastSegmentEnd = segments.reduce((m, s) => Math.max(m, s.endSec), 0);
  const lastEvent = events.reduce((m, e) => Math.max(m, e.timestamp.relative), 0);
  const durationSec = Math.round(
    started && completed && completed > started
      ? Math.max((completed.getTime() - started.getTime()) / 1000, lastSegmentEnd)
      : Math.max(lastSegmentEnd, lastEvent),
  );
  const stats = buildParticipantStats({
    participants: people,
    events,
    speakerTimeline: timeline,
    segments,
    endSec: durationSec,
  });
  await storeRecordingData(rec, stats, segments, started ?? null, speakerTurnsFrom(timeline, durationSec));
  await getDb()
    .update(recordings)
    .set({
      status: 'done',
      transcriptStatus: transcriptUrl ? 'done' : transcriptState === 'failed' ? 'failed' : 'done',
      recallRecordingId: recording.id,
      recallTranscriptId: media?.transcript?.id ?? null,
      recallParticipantEventsId: media?.participant_events?.id ?? null,
      startedAt: started ?? rec.startedAt,
      endedAt: completed ?? rec.endedAt,
      durationSec,
      language: entries[0]?.language_code ?? rec.language,
      importedAt: new Date(),
      lastSyncedAt: new Date(),
      ...(transcriptUrl ? {} : { failureMessage: 'Recall did not return a transcript for this recording.' }),
    })
    .where(eq(recordings.id, rec.id));
  await finishProcessing(rec);
  return { segments: segments.length, participants: stats.length };
}
