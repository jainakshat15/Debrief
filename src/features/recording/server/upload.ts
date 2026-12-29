import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { classes, recordings } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { AppError, notFound } from '@/lib/errors';
import { enqueue } from '@/lib/jobs';
import { getFileRow, markFileReady } from '@/lib/storage';
import { track } from '@/lib/usage';
import { activeBotRecording } from './bot';
import { loadTeacherClass, setClassStatus } from './classes';
import { finishProcessing, storeRecordingData } from './lifecycle';
import { buildParticipantStats } from './participants';
import { getTranscriber } from './transcriber';

/** The uploaded recording file, checked (this workspace, the uploader or an admin, a recording) and marked ready. */
export async function assertUploadableFile(ctx: TeacherContext, fileId: string) {
  const file = await getFileRow(fileId);
  if (!file || file.orgId !== ctx.orgId || file.status === 'deleted') throw notFound('File');
  if (file.purpose !== 'recording') {
    throw new AppError('VALIDATION', { message: 'Upload a video or audio recording.', fieldErrors: { file: ['Upload a video or audio recording.'] } });
  }
  if (file.ownerId !== ctx.userId && !ctx.isOrgAdmin) throw notFound('File');
  return file.status === 'ready' ? file : await markFileReady(file.id);
}

/**
 * "Upload a recording": the browser uploads the file with a presigned URL (`POST /api/files/upload-url` with
 * purpose `recording`, feature `recording`, then `PATCH /api/files/<id>`), then calls `attachUpload`.
 */
export async function attachUpload(ctx: TeacherContext, input: { classId: string; fileId: string }) {
  const cls = await loadTeacherClass(ctx, input.classId);
  const ready = await assertUploadableFile(ctx, input.fileId);
  if (cls.status === 'cancelled') throw new AppError('CONFLICT', { message: 'This class was cancelled.' });
  if (cls.status === 'recording') {
    throw new AppError('CONFLICT', { message: 'The bot is recording this class right now. Upload after it finishes.' });
  }
  const pendingBot = await activeBotRecording(ctx.orgId, cls.id);
  if (pendingBot && pendingBot.status !== 'pending') {
    throw new AppError('CONFLICT', { message: 'The bot is in this meeting. Upload after it finishes.' });
  }
  const db = getDb();
  if (pendingBot) {
    // An upload replaces a bot that hasn't joined yet.
    await enqueue('recording.schedule-bot', { classId: cls.id }, { orgId: cls.orgId, teacherId: cls.teacherId, delayMs: 1000 });
  }
  // Replace earlier recordings of the class (we keep one current recording per class).
  await db
    .update(recordings)
    .set({ status: 'deleted' })
    .where(and(eq(recordings.classId, cls.id), inArray(recordings.status, ['done', 'failed'])));
  const [rec] = await db
    .insert(recordings)
    .values({
      orgId: cls.orgId,
      classId: cls.id,
      source: 'upload',
      provider: 'upload',
      status: 'processing',
      transcriptStatus: 'processing',
      mediaFileId: ready.id,
      sourceFilename: ready.filename,
      startedAt: cls.startsAt,
      statusHistory: [{ code: 'uploaded', subCode: null, at: new Date().toISOString() }],
    })
    .returning();
  if (!rec) throw new AppError('INTERNAL');
  await db
    .update(classes)
    .set({ recordingSource: 'upload' })
    .where(and(eq(classes.id, cls.id), eq(classes.orgId, cls.orgId)));
  if (cls.status === 'scheduled' || cls.status === 'failed' || cls.status === 'bot_joining') {
    await setClassStatus({ orgId: cls.orgId, classId: cls.id }, 'processing', { failureReason: null });
  } else if (cls.status === 'needs_review' || cls.status === 'ready') {
    await setClassStatus({ orgId: cls.orgId, classId: cls.id }, 'processing');
  }
  await enqueue(
    'recording.transcribe-upload',
    { recordingId: rec.id },
    { orgId: cls.orgId, teacherId: cls.teacherId, dedupeKey: `recording.transcribe:${rec.id}` },
  );
  await track(ctx, 'recording.uploaded', { classId: cls.id, sizeBytes: ready.sizeBytes });
  return { recordingId: rec.id };
}

/** `recording.transcribe-upload`: transcript + speakers for an uploaded file. */
export async function transcribeUpload(recordingId: string) {
  const db = getDb();
  const [rec] = await db.select().from(recordings).where(eq(recordings.id, recordingId)).limit(1);
  if (!rec || rec.status === 'deleted') return { skipped: true };
  if (rec.status === 'done') return { skipped: true };
  const file = rec.mediaFileId ? await getFileRow(rec.mediaFileId) : null;
  if (!file) throw new AppError('NOT_FOUND', { message: 'The uploaded file is missing.', retryable: false });
  const transcriber = getTranscriber();
  if (!transcriber) {
    // No speech-to-text here: the video is ready to watch and share as it is.
    await db
      .update(recordings)
      .set({ status: 'done', transcriptStatus: 'pending', importedAt: new Date() })
      .where(eq(recordings.id, rec.id));
    await finishProcessing(rec);
    return { segments: 0 };
  }
  try {
    const result = await transcriber.transcribe({
      storageKey: file.storageKey,
      mimeType: file.mimeType,
      filename: file.filename,
      sizeBytes: file.sizeBytes,
    });
    const speakers = new Map<string, string | null>();
    for (const s of result.segments) if (!speakers.has(s.speakerExternalId)) speakers.set(s.speakerExternalId, s.speakerName);
    const stats = buildParticipantStats({
      participants: [...speakers].map(([id, name], i) => ({ id, name, is_host: i === 0 })),
      events: [],
      speakerTimeline: [],
      segments: result.segments,
      endSec: result.durationSec,
    });
    await storeRecordingData(rec, stats, result.segments, rec.startedAt);
    await db
      .update(recordings)
      .set({
        status: 'done',
        transcriptStatus: 'done',
        durationSec: Math.round(result.durationSec),
        language: result.language,
        importedAt: new Date(),
        endedAt: rec.startedAt ? new Date(rec.startedAt.getTime() + result.durationSec * 1000) : null,
      })
      .where(eq(recordings.id, rec.id));
    await finishProcessing(rec);
    return { segments: result.segments.length };
  } catch (error) {
    if (error instanceof AppError && error.retryable === false) {
      await db
        .update(recordings)
        .set({ status: 'failed', transcriptStatus: 'failed', failureCode: 'transcription_failed', failureMessage: error.message })
        .where(eq(recordings.id, rec.id));
      await setClassStatus({ orgId: rec.orgId, classId: rec.classId }, 'failed', { failureReason: error.message });
      return { failed: true };
    }
    throw error;
  }
}
