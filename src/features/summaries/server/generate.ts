import 'server-only';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { classActionItems, classConcepts, classMoments, classSummaries, classTopics, classes } from '@/db/schema';
import { setClassStatus } from '@/features/recording';
import { ai, aiCallerForTeacher, registerAiFixture, type AiCaller } from '@/lib/ai';
import { getDb, withTransaction } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { inputCharsFor } from '@/lib/ai/connections';
import { AppError } from '@/lib/errors';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import { enqueue, isJobWaiting } from '@/lib/jobs';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import {
  chunkNotesSchema,
  classSummarySchema,
  detectedTopicsSchema,
  topicSummarySchema,
  tldrSchema,
  type ClassSummaryOutput,
  type DetectedTopics,
} from './ai-schemas';
import { chunkTranscript, clock, formatLine, transcriptLength, type ChunkSegment } from './chunking';
import {
  ensureSummary,
  plannedTopicNames,
  promptContext,
  saveVersion,
  summaryOf,
  syllabusCandidates,
  topicsOf,
  transcriptOf,
} from './data';
import { draftSummary, draftTopics, matchSyllabusTopic } from './heuristics';

/** Transcripts longer than this are summarised chunk by chunk first (map → reduce). */
export const DIRECT_LIMIT_CHARS = 120_000;

type Cls = typeof classes.$inferSelect;

async function loadClass(classId: string): Promise<Cls | null> {
  const [cls] = await getDb().select().from(classes).where(eq(classes.id, classId)).limit(1);
  return cls ?? null;
}

/**
 * In development the fake AI provider would answer with values sampled from the JSON schema. To keep the demo
 * meaningful we register a transcript-grounded draft as the fake's answer for this call (never in tests, which
 * register their own fixtures, and never with a real provider).
 */
function devFixture<T>(task: string, value: () => T) {
  const env = getEnv();
  if (env.ai.provider !== 'fake' || process.env.NODE_ENV === 'test') return;
  registerAiFixture(task, () => ({ object: value() }));
}

const SYSTEM = (language: string, tone: string, lens: string) =>
  [
    'You are Debrief, an assistant that turns a recorded class into clear study material for students.',
    `Write in ${language}. Tone: ${tone.toLowerCase()}, plain words, short sentences.`,
    'Only use what was said in the class transcript. Never invent facts, names or timestamps.',
    'Timestamps are seconds from the start of the recording; each transcript line shows them as "[m:ss | Ns]".',
    lens ? `Context layers:\n${lens}` : '',
  ]
    .filter(Boolean)
    .join('\n');

async function callerFor(cls: Cls, orgMaxTier: string | null): Promise<AiCaller> {
  return aiCallerForTeacher(cls.teacherId, cls.orgId, orgMaxTier);
}

/** Map step for long transcripts: notes, topics and moments per chunk. */
async function chunkNotes(cls: Cls, caller: AiCaller, system: string, segments: ChunkSegment[], maxChars: number) {
  const chunks = chunkTranscript(segments, { maxChars: Math.min(48_000, maxChars) });
  const notes: string[] = [];
  for (const chunk of chunks) {
    const res = await ai.generateObject({
      feature: 'summaries',
      task: 'summaries.chunk_notes',
      caller,
      kind: 'long_context',
      system,
      schema: chunkNotesSchema,
      schemaName: 'chunk_notes',
      prompt: `Part ${chunk.index + 1} of ${chunks.length} of the class "${cls.title}" (${clock(chunk.startSec)}–${clock(chunk.endSec)}).\nWrite concise notes of what was taught, the topics with their start and end seconds, and key moments (questions, mistakes, important explanations).\n\nTranscript:\n${chunk.text}`,
    });
    const o = res.object;
    notes.push(
      `Part ${chunk.index + 1} (${clock(chunk.startSec)}–${clock(chunk.endSec)}):`,
      ...o.notes.map((n) => `- ${n}`),
      ...o.topics.map((t) => `- topic "${t.title}" ${Math.round(t.startSec)}s–${Math.round(t.endSec)}s`),
      ...o.moments.map((m) => `- moment at ${Math.round(m.atSec)}s: ${m.title}: ${m.text}`),
    );
  }
  return fitNotes(notes, maxChars);
}

/** Notes of a long class for a small model: every part gives up its last points until all of them fit. */
export function fitNotes(notes: readonly string[], maxChars: number): string {
  const parts = notes.join('\n').split(/\n(?=Part \d+ \()/);
  const share = Math.floor(maxChars / parts.length);
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  if (total <= maxChars) return parts.join('\n');
  return parts.map((p) => (p.length <= share ? p : p.slice(0, share).replace(/\n[^\n]*$/, ''))).join('\n');
}

/** Transcript text for a prompt: the full transcript, or chunk notes when it is too long. */
async function transcriptForPrompt(cls: Cls, caller: AiCaller, system: string, segments: ChunkSegment[]) {
  const limit = await inputCharsFor(caller.teacherId ?? caller.userId, DIRECT_LIMIT_CHARS);
  if (transcriptLength(segments) <= limit) {
    return { kind: 'transcript' as const, text: segments.map(formatLine).join('\n') };
  }
  return { kind: 'notes' as const, text: await chunkNotes(cls, caller, system, segments, limit) };
}

/** Cleans AI topics: sorted, inside the recording, no overlaps, no zero-length parts. */
export function normaliseTopics<T extends { startSec: number; endSec: number }>(topics: readonly T[], durationSec: number): T[] {
  const sorted = [...topics]
    .map((t) => ({ ...t, startSec: Math.max(0, Math.min(durationSec, t.startSec)), endSec: Math.max(0, Math.min(durationSec, t.endSec)) }))
    .sort((a, b) => a.startSec - b.startSec);
  return sorted.map((t, i) => {
    const next = sorted[i + 1];
    const end = next ? next.startSec : Math.max(t.endSec, durationSec);
    return { ...t, endSec: Math.max(t.startSec + 1, end) };
  });
}

/**
 * `summaries.detect-topics`: after processing, the AI splits the recording into topics for the quick review
 * ("Check AI's list"). Skipped once the teacher has reviewed (their topics are never overwritten).
 */
export async function detectTopics(classId: string) {
  const cls = await loadClass(classId);
  if (!cls) return { skipped: 'class_missing' };
  if (!(await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'summaries'))) return { skipped: 'feature_off' };
  const summary = await ensureSummary(cls);
  if (summary.status === 'ready' || summary.status === 'generating' || cls.reviewedAt) return { skipped: 'reviewed' };
  const transcript = await transcriptOf(cls);
  if (!transcript || transcript.segments.length === 0) return { skipped: 'no_transcript' };
  const ctx = await promptContext(cls);
  const caller = await callerFor(cls, ctx.orgMaxTier);
  const system = SYSTEM(ctx.language, ctx.tone, ctx.lens);
  const planned = await plannedTopicNames(cls);
  devFixture<DetectedTopics>('summaries.detect_topics', () => draftTopics(transcript.segments, transcript.durationSec, planned));
  const source = await transcriptForPrompt(cls, caller, system, transcript.segments);
  const res = await ai.generateObject({
    feature: 'summaries',
    task: 'summaries.detect_topics',
    caller,
    kind: 'long_context',
    system,
    schema: detectedTopicsSchema,
    schemaName: 'class_topics',
    prompt: [
      `Split the class "${cls.title}" (${Math.round(transcript.durationSec)} seconds long) into the topics it covered, in order.`,
      planned.length ? `The teacher planned: ${planned.join('; ')}. Use these names when they fit.` : '',
      'Each topic needs a short title (2-6 words) and its start and end in seconds. Cover the whole recording.',
      source.kind === 'notes' ? `Notes of the class:\n${source.text}` : `Transcript:\n${source.text}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  });
  const candidates = await syllabusCandidates(cls);
  const found = normaliseTopics(res.object.topics, transcript.durationSec);
  await withTransaction(async (tx) => {
    await tx.delete(classTopics).where(and(eq(classTopics.classId, cls.id), eq(classTopics.source, 'ai')));
    await tx.insert(classTopics).values(
      found.map((t, i) => ({
        orgId: cls.orgId,
        classId: cls.id,
        title: t.title,
        startSec: t.startSec,
        endSec: t.endSec,
        position: i,
        source: 'ai' as const,
        topicId: matchSyllabusTopic(t.title, candidates),
      })),
    );
  });
  return { topics: found.length };
}

export type GenerateSection = 'all' | 'tldr' | `ctp_${string}`;

/**
 * A failed run. A summary that already had content (a regeneration) goes back to `ready` with the error noted, so
 * the published version stays visible to students; a first run is `failed`.
 */
async function markFailed(classId: string, message: string) {
  const [row] = await getDb()
    .select({ tldr: classSummaries.tldr })
    .from(classSummaries)
    .where(eq(classSummaries.classId, classId))
    .limit(1);
  await getDb()
    .update(classSummaries)
    .set({ status: row?.tldr ? 'ready' : 'failed', error: message, generatingSection: null })
    .where(eq(classSummaries.classId, classId));
}

/**
 * `summaries.generate`: writes the summary (TL;DR, per-topic summaries with key points and timestamps, key moments,
 * follow-ups, concepts, action items) with the teacher's tier and the `long_context` model. `section` regenerates
 * only the TL;DR or one topic. The previous content is kept as a version.
 */
export async function generateSummary(classId: string, section: GenerateSection, requestedBy: string | null) {
  const cls = await loadClass(classId);
  if (!cls) return { skipped: 'class_missing' };
  if (!(await isFeatureEnabledFor({ teacherId: cls.teacherId, orgId: cls.orgId }, 'summaries'))) {
    await markFailed(cls.id, 'AI summaries were turned off before this was written.');
    return { skipped: 'feature_off' };
  }
  const transcript = await transcriptOf(cls);
  if (!transcript || transcript.segments.length === 0) {
    await markFailed(cls.id, 'There is no transcript to summarise.');
    return { failed: 'no_transcript' };
  }
  const ctx = await promptContext(cls);
  const caller = await callerFor(cls, ctx.orgMaxTier);
  const notes = cls.reviewSetup?.notes?.trim();
  const system = SYSTEM(ctx.language, ctx.tone, ctx.lens + (notes ? `\nThe teacher asked to emphasise: ${notes}` : ''));
  const current = (await topicsOf(cls.id)).filter((t) => t.included);
  try {
    if (section === 'tldr') return await regenerateTldr(cls, caller, system, current, requestedBy);
    if (section !== 'all') return await regenerateTopic(cls, caller, system, transcript.segments, section, requestedBy);

    const mode = cls.reviewMode ?? 'auto';
    const given = current.length ? current : draftTopics(transcript.segments, transcript.durationSec, await plannedTopicNames(cls)).topics.map((t, i) => ({ ...t, id: `new_${i}`, topicId: null }));
    devFixture<ClassSummaryOutput>('summaries.class_summary', () => draftSummary(transcript.segments, given, transcript.host));
    const source = await transcriptForPrompt(cls, caller, system, transcript.segments);
    const todos = cls.sections?.todos !== false;
    const res = await ai.generateObject({
      feature: 'summaries',
      task: 'summaries.class_summary',
      caller,
      kind: 'long_context',
      system,
      schema: classSummarySchema,
      schemaName: 'class_summary',
      maxTokens: 6000,
      prompt: [
        `Write the summary of the class "${cls.title}".`,
        mode === 'auto'
          ? `Topics found so far (you may refine titles and times):\n${given.map((t, i) => `${i + 1}. ${t.title} (${Math.round(t.startSec)}s–${Math.round(t.endSec)}s)`).join('\n')}`
          : `Use exactly these topics, in this order, with these times (the teacher chose them):\n${given.map((t, i) => `${i + 1}. ${t.title} (${Math.round(t.startSec)}s–${Math.round(t.endSec)}s)`).join('\n')}`,
        'For each topic: a summary a student can revise from, up to 5 key points, examples used in class, a signal of how well the class understood it (good, mixed or weak — from questions and mistakes), a one-line note for the teacher, and key terms with definitions.',
        'Also: a TL;DR of 2-3 sentences, key moments (good questions, common mistakes, important explanations) with their second, follow-ups to prepare before the next class.',
        todos ? 'Action items: to-dos for the teacher and for students.' : 'Leave action items empty.',
        source.kind === 'notes' ? `Notes of the class (the transcript was long):\n${source.text}` : `Transcript:\n${source.text}`,
      ].join('\n\n'),
    });
    await writeSummary(cls, res.object, mode, given, transcript.durationSec, { model: res.model, tier: caller.aiTier.key }, requestedBy);
    return { ok: true, topics: res.object.topics.length };
  } catch (error) {
    if (isJobWaiting(error)) throw error; // the teacher's computer is working on it
    const message = error instanceof AppError ? error.message : 'The AI could not write the summary.';
    logger.warn({ classId, section, err: message }, 'summaries: generation failed');
    await markFailed(cls.id, message);
    if (error instanceof AppError && error.retryable) throw error;
    return { failed: message };
  }
}

async function writeSummary(
  cls: Cls,
  out: ClassSummaryOutput,
  mode: 'auto' | 'check' | 'manual',
  given: readonly { id: string; title: string; startSec: number; endSec: number; topicId: string | null }[],
  durationSec: number,
  meta: { model: string; tier: string },
  requestedBy: string | null,
) {
  const candidates = await syllabusCandidates(cls);
  await withTransaction(async (tx) => {
    const before = await summaryOf(cls.id, tx);
    const had = !!before?.tldr;
    if (had) await saveVersion(cls, 'regenerated', requestedBy, tx);
    const keepTopics = mode !== 'auto' && given.length > 0 && given.every((g) => !g.id.startsWith('new_'));
    const topics = keepTopics
      ? given.map((g, i) => {
          const o = out.topics[i] ?? out.topics.find((t) => t.title.toLowerCase() === g.title.toLowerCase());
          return { ...g, out: o };
        })
      : normaliseTopics(out.topics, durationSec).map((o) => ({ id: null as string | null, title: o.title, startSec: o.startSec, endSec: o.endSec, topicId: matchSyllabusTopic(o.title, candidates), out: o }));

    if (!keepTopics) await tx.delete(classTopics).where(eq(classTopics.classId, cls.id));
    const topicIds: { id: string; startSec: number; endSec: number }[] = [];
    for (const [i, t] of topics.entries()) {
      const fields = {
        summary: t.out?.summary ?? null,
        points: t.out?.points ?? [],
        examples: t.out?.examples ?? [],
        signal: t.out?.signal ?? null,
        teacherNote: t.out?.teacherNote ?? null,
        position: i,
      };
      if (t.id) {
        await tx.update(classTopics).set(fields).where(eq(classTopics.id, t.id));
        topicIds.push({ id: t.id, startSec: t.startSec, endSec: t.endSec });
      } else {
        const [row] = await tx
          .insert(classTopics)
          .values({ orgId: cls.orgId, classId: cls.id, title: t.title, startSec: t.startSec, endSec: t.endSec, topicId: t.topicId, source: 'ai', ...fields })
          .returning({ id: classTopics.id });
        if (row) topicIds.push({ id: row.id, startSec: t.startSec, endSec: t.endSec });
      }
    }
    const topicAt = (sec: number) => topicIds.find((t) => sec >= t.startSec && sec < t.endSec)?.id ?? null;

    await tx.delete(classMoments).where(and(eq(classMoments.classId, cls.id), eq(classMoments.kind, 'key'), eq(classMoments.source, 'ai')));
    if (out.keyMoments.length) {
      await tx.insert(classMoments).values(
        out.keyMoments.map((m) => ({ orgId: cls.orgId, classId: cls.id, kind: 'key' as const, atSeconds: m.atSec, title: m.title, text: m.text, classTopicId: topicAt(m.atSec), source: 'ai' as const })),
      );
    }
    await tx.delete(classConcepts).where(eq(classConcepts.classId, cls.id));
    const concepts = topics.flatMap((t, i) => (t.out?.concepts ?? []).map((c) => ({ ...c, classTopicId: topicIds[i]?.id ?? null })));
    if (concepts.length) {
      await tx.insert(classConcepts).values(concepts.map((c) => ({ orgId: cls.orgId, classId: cls.id, classTopicId: c.classTopicId, term: c.term, definition: c.definition })));
    }
    await tx.delete(classActionItems).where(and(eq(classActionItems.classId, cls.id), eq(classActionItems.source, 'ai')));
    if (cls.sections?.todos !== false) {
      const items = [
        ...out.actionItems.teacher.map((text) => ({ audience: 'teacher' as const, text })),
        ...out.actionItems.students.map((text) => ({ audience: 'student' as const, text })),
      ];
      if (items.length) {
        await tx.insert(classActionItems).values(items.map((it, i) => ({ orgId: cls.orgId, classId: cls.id, audience: it.audience, text: it.text, position: i, source: 'ai' as const })));
      }
    }
    await tx
      .update(classSummaries)
      .set({
        status: 'ready',
        tldr: out.tldr,
        nextPrep: out.followUps,
        version: had ? (before?.version ?? 1) + 1 : (before?.version ?? 1),
        model: meta.model,
        tier: meta.tier,
        generatedAt: new Date(),
        error: null,
        generatingSection: null,
        lens: cls.reviewSetup?.notes ?? null,
      })
      .where(eq(classSummaries.classId, cls.id));
  });
  await setClassStatus({ orgId: cls.orgId, classId: cls.id }, 'ready', { reviewedAt: new Date() });
  const owner = { teacherId: cls.teacherId, orgId: cls.orgId };
  // Hand-off to AI-made content (owned by the ai_content feature): "content to create now" from the quick review.
  const types = cls.sections?.content === false ? [] : cls.autoContentTypes;
  if (types.length && (await isFeatureEnabledFor(owner, 'ai_content'))) {
    await enqueue(
      'ai_content.generate-from-class',
      { classId: cls.id, types, difficulty: cls.difficulty ?? cls.reviewSetup?.difficulty ?? 'mixed' },
      { orgId: cls.orgId, teacherId: cls.teacherId, dedupeKey: `ai_content.from_class:${cls.id}:${cls.reviewSetup?.submittedAt ?? 'auto'}` },
    );
  }
  await notify({
    feature: 'summaries',
    type: 'summaries.ready',
    orgId: cls.orgId,
    teacherId: cls.teacherId,
    audience: 'teacher',
    userIds: [cls.teacherId],
    title: `Summary ready: ${cls.title}`,
    body: 'Check it, edit anything, then share it with students.',
    href: `/teach/classes/${cls.id}?tab=summary`,
  });
}

async function regenerateTldr(cls: Cls, caller: AiCaller, system: string, topics: Awaited<ReturnType<typeof topicsOf>>, requestedBy: string | null) {
  const summary = await summaryOf(cls.id);
  const fallback = () => ({ tldr: `This class covered ${topics.map((t) => t.title).join(', ')}.` });
  devFixture('summaries.tldr', fallback);
  const res = await ai.generateObject({
    feature: 'summaries',
    task: 'summaries.tldr',
    caller,
    system,
    schema: tldrSchema,
    schemaName: 'tldr',
    prompt: `Rewrite the TL;DR (2-3 sentences) of the class "${cls.title}" from its topic summaries:\n${topics.map((t, i) => `${i + 1}. ${t.title}: ${t.summary ?? ''}`).join('\n')}\n\nCurrent TL;DR: ${summary?.tldr ?? '(none)'}`,
  });
  await saveVersion(cls, 'regenerated', requestedBy);
  await getDb()
    .update(classSummaries)
    .set({ tldr: res.object.tldr, version: (summary?.version ?? 1) + 1, status: 'ready', generatingSection: null, error: null })
    .where(eq(classSummaries.classId, cls.id));
  return { ok: true };
}

async function regenerateTopic(cls: Cls, caller: AiCaller, system: string, segments: ChunkSegment[], topicId: string, requestedBy: string | null) {
  const topic = (await topicsOf(cls.id)).find((t) => t.id === topicId);
  if (!topic) throw new AppError('NOT_FOUND', { message: 'Topic not found.', retryable: false });
  const part = segments.filter((s) => s.startSec >= topic.startSec - 5 && s.startSec < topic.endSec + 5);
  const limit = await inputCharsFor(caller.teacherId ?? caller.userId, DIRECT_LIMIT_CHARS);
  const lines = chunkTranscript(part, { maxChars: limit })[0]?.text ?? '';
  devFixture<z.infer<typeof topicSummarySchema>>('summaries.topic_summary', () => {
    const d = draftSummary(segments, [topic], null).topics[0];
    if (!d) throw new Error('no draft');
    return d;
  });
  const res = await ai.generateObject({
    feature: 'summaries',
    task: 'summaries.topic_summary',
    caller,
    kind: 'long_context',
    system,
    schema: topicSummarySchema,
    schemaName: 'topic_summary',
    prompt: `Rewrite the summary of the topic "${topic.title}" (${Math.round(topic.startSec)}s–${Math.round(topic.endSec)}s) of the class "${cls.title}". Keep the title and times.\n\nTranscript of this part:\n${lines}`,
  });
  const summary = await summaryOf(cls.id);
  await saveVersion(cls, 'regenerated', requestedBy);
  await withTransaction(async (tx) => {
    await tx
      .update(classTopics)
      .set({ summary: res.object.summary, points: res.object.points, examples: res.object.examples, signal: res.object.signal, teacherNote: res.object.teacherNote })
      .where(eq(classTopics.id, topic.id));
    await tx
      .update(classSummaries)
      .set({ version: (summary?.version ?? 1) + 1, status: 'ready', generatingSection: null, error: null })
      .where(eq(classSummaries.classId, cls.id));
  });
  return { ok: true };
}
