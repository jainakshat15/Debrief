import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  classActionItems,
  classConcepts,
  classMoments,
  classSummaries,
  classSummaryVersions,
  classTopics,
  organizations,
  teacherProfiles,
  topics as syllabusTopics,
  type SummarySnapshot,
} from '@/db/schema';
import { currentRecording, loadSegments, type ClassRow } from '@/features/recording';
import { getDb, type Db, type Tx } from '@/lib/db';
import type { ChunkSegment } from './chunking';

export type SummaryRow = typeof classSummaries.$inferSelect;
export type ClassTopicRow = typeof classTopics.$inferSelect;

export async function summaryOf(classId: string, db: Db | Tx = getDb()): Promise<SummaryRow | null> {
  const [row] = await db.select().from(classSummaries).where(eq(classSummaries.classId, classId)).limit(1);
  return row ?? null;
}

/** Creates the summary row if missing (status `pending`). */
export async function ensureSummary(cls: Pick<ClassRow, 'id' | 'orgId'>, db: Db | Tx = getDb()): Promise<SummaryRow> {
  await db.insert(classSummaries).values({ orgId: cls.orgId, classId: cls.id }).onConflictDoNothing({ target: classSummaries.classId });
  const row = await summaryOf(cls.id, db);
  if (!row) throw new Error('summary row missing');
  return row;
}

export async function topicsOf(classId: string, db: Db | Tx = getDb()): Promise<ClassTopicRow[]> {
  return db.select().from(classTopics).where(eq(classTopics.classId, classId)).orderBy(asc(classTopics.position), asc(classTopics.startSec));
}

/** The class's transcript as chunkable segments, plus the host's display name and the duration. */
export async function transcriptOf(cls: Pick<ClassRow, 'id' | 'orgId'>) {
  const rec = await currentRecording(cls.orgId, cls.id);
  if (!rec || rec.status !== 'done') return null;
  const segs = await loadSegments(rec.id);
  const segments: ChunkSegment[] = segs.map((s) => ({ startSec: s.startSec, endSec: s.endSec, speaker: s.speaker, text: s.text }));
  // The host is whoever talks most (the teacher), unless Recall marked one.
  const talk = new Map<string, number>();
  for (const s of segments) talk.set(s.speaker, (talk.get(s.speaker) ?? 0) + (s.endSec - s.startSec));
  const host = [...talk].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const durationSec = rec.durationSec ?? segments.reduce((m, s) => Math.max(m, s.endSec), 0);
  return { recording: rec, segments, host, durationSec: Math.max(1, durationSec) };
}

/** Syllabus topics the class can map to: its chapter's topics, else its planned topics. */
export async function syllabusCandidates(cls: Pick<ClassRow, 'chapterId' | 'plannedTopicIds' | 'orgId'>) {
  const db = getDb();
  if (cls.chapterId) {
    return db
      .select({ id: syllabusTopics.id, name: syllabusTopics.name })
      .from(syllabusTopics)
      .where(and(eq(syllabusTopics.orgId, cls.orgId), eq(syllabusTopics.chapterId, cls.chapterId)))
      .orderBy(asc(syllabusTopics.position));
  }
  if (cls.plannedTopicIds.length) {
    return db
      .select({ id: syllabusTopics.id, name: syllabusTopics.name })
      .from(syllabusTopics)
      .where(and(eq(syllabusTopics.orgId, cls.orgId), inArray(syllabusTopics.id, cls.plannedTopicIds)));
  }
  return [];
}

export async function plannedTopicNames(cls: Pick<ClassRow, 'plannedTopicIds' | 'orgId'>): Promise<string[]> {
  if (!cls.plannedTopicIds.length) return [];
  const rows = await getDb()
    .select({ id: syllabusTopics.id, name: syllabusTopics.name })
    .from(syllabusTopics)
    .where(and(eq(syllabusTopics.orgId, cls.orgId), inArray(syllabusTopics.id, cls.plannedTopicIds)));
  return cls.plannedTopicIds.map((id) => rows.find((r) => r.id === id)?.name).filter((n): n is string => !!n);
}

/** AI context layers for prompts: workspace + teacher + class, and the teacher's language and tone. */
export async function promptContext(cls: Pick<ClassRow, 'orgId' | 'teacherId' | 'aiContext'>) {
  const db = getDb();
  const [org] = await db.select({ settings: organizations.settings, aiMaxTier: organizations.aiMaxTier }).from(organizations).where(eq(organizations.id, cls.orgId)).limit(1);
  const [profile] = await db
    .select({ language: teacherProfiles.language, tone: teacherProfiles.tone, aiContext: teacherProfiles.aiContext, emphasis: teacherProfiles.emphasis, style: teacherProfiles.teachingStyle })
    .from(teacherProfiles)
    .where(eq(teacherProfiles.userId, cls.teacherId))
    .limit(1);
  const layers = [
    org?.settings.platformContext && `Institution: ${org.settings.platformContext}`,
    org?.settings.orgContext && `School: ${org.settings.orgContext}`,
    profile?.aiContext && `Teacher: ${profile.aiContext}`,
    profile?.emphasis.length ? `The teacher usually wants emphasis on: ${profile.emphasis.join(', ')}.` : null,
    profile?.style.length ? `Teaching style: ${profile.style.join(', ')}.` : null,
    cls.aiContext && `This class: ${cls.aiContext}`,
  ].filter((x): x is string => !!x);
  return {
    orgMaxTier: org?.aiMaxTier ?? null,
    language: org?.settings.language ?? profile?.language ?? 'English',
    tone: profile?.tone ?? 'Encouraging',
    lens: layers.join('\n'),
  };
}

/** Current summary content as a version snapshot. */
export async function snapshotOf(classId: string, db: Db | Tx = getDb()): Promise<SummarySnapshot> {
  const summary = await summaryOf(classId, db);
  const topics = await topicsOf(classId, db);
  const moments = await db
    .select()
    .from(classMoments)
    .where(and(eq(classMoments.classId, classId), eq(classMoments.kind, 'key')))
    .orderBy(asc(classMoments.atSeconds));
  return {
    tldr: summary?.tldr ?? null,
    nextPrep: summary?.nextPrep ?? [],
    topics: topics
      .filter((t) => t.included)
      .map((t) => ({
        title: t.title,
        startSec: t.startSec,
        endSec: t.endSec,
        summary: t.summary,
        points: t.points,
        examples: t.examples,
        signal: t.signal,
        teacherNote: t.teacherNote,
        topicId: t.topicId,
      })),
    moments: moments.map((m) => ({ atSeconds: m.atSeconds, title: m.title, text: m.text })),
  };
}

/** Stores the current content as a version (skipped when there is nothing written yet). */
export async function saveVersion(
  cls: Pick<ClassRow, 'id' | 'orgId'>,
  reason: 'generated' | 'edited' | 'regenerated' | 'restored',
  userId: string | null,
  db: Db | Tx = getDb(),
): Promise<number | null> {
  const summary = await summaryOf(cls.id, db);
  if (!summary?.tldr) return null;
  const snapshot = await snapshotOf(cls.id, db);
  await db
    .insert(classSummaryVersions)
    .values({ orgId: cls.orgId, classId: cls.id, version: summary.version, reason, snapshot, createdById: userId })
    .onConflictDoUpdate({
      target: [classSummaryVersions.classId, classSummaryVersions.version],
      set: { snapshot, reason, createdById: userId },
    });
  return summary.version;
}

export { classActionItems, classConcepts, classMoments };
