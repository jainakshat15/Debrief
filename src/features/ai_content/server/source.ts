import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  chapters,
  classes,
  classSummaries,
  classTopics,
  subjects,
  topics,
  transcriptSegments,
} from '@/db/schema';
import { inputCharsFor } from '@/lib/ai/connections';
import { getDb, type Db } from '@/lib/db';
import { featureDisabled, notFound } from '@/lib/errors';
import { isFeatureEnabledFor } from '@/lib/features/engine';

/**
 * Builds the material the AI writes from: a class (summary + topic notes + transcript), syllabus topics (names, plus
 * what was said about them in the teacher's own recent classes), or pasted text. Reads other features' tables
 * directly, org- and teacher-scoped, and only the parts whose feature is on for the teacher: transcripts need
 * `recording`, summaries and topic notes need `summaries`, syllabus topics need `syllabus`.
 */

interface MaterialAccess {
  recording: boolean;
  summaries: boolean;
  syllabus: boolean;
}

async function materialAccess(orgId: string, teacherId: string): Promise<MaterialAccess> {
  const owner = { teacherId, orgId };
  const [recording, summaries, syllabus] = await Promise.all([
    isFeatureEnabledFor(owner, 'recording'),
    isFeatureEnabledFor(owner, 'summaries'),
    isFeatureEnabledFor(owner, 'syllabus'),
  ]);
  return { recording, summaries, syllabus };
}

const TRANSCRIPT_CHARS = 14_000;
const TEXT_CHARS = 20_000;

export interface SourceMaterial {
  /** Short label for titles ("Graphs Deep-Dive" / "BFS, DFS"). */
  label: string;
  /** Text block for the prompt. */
  text: string;
  topics: { id: string; name: string }[];
}

export async function topicNames(orgId: string, topicIds: readonly string[], db: Db = getDb()) {
  if (!topicIds.length) return [];
  const rows = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .where(and(eq(topics.orgId, orgId), inArray(topics.id, [...topicIds])));
  return topicIds.flatMap((id) => rows.find((r) => r.id === id) ?? []);
}

export async function classMaterial(
  orgId: string,
  teacherId: string,
  classId: string,
  db: Db = getDb(),
): Promise<SourceMaterial> {
  const [cls] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.orgId, orgId), eq(classes.id, classId), eq(classes.teacherId, teacherId)))
    .limit(1);
  if (!cls) throw notFound('Class');
  const access = await materialAccess(orgId, teacherId);
  const [summary] = !access.summaries
    ? []
    : await db
        .select({ tldr: classSummaries.tldr, nextPrep: classSummaries.nextPrep })
        .from(classSummaries)
        .where(and(eq(classSummaries.orgId, orgId), eq(classSummaries.classId, classId)))
        .limit(1);
  const ctopics = !access.summaries
    ? []
    : await db
        .select({
          title: classTopics.title,
          topicId: classTopics.topicId,
          summary: classTopics.summary,
          points: classTopics.points,
          examples: classTopics.examples,
          included: classTopics.included,
        })
        .from(classTopics)
        .where(and(eq(classTopics.orgId, orgId), eq(classTopics.classId, classId)))
        .orderBy(asc(classTopics.position));
  const segments = !access.recording
    ? []
    : await db
        .select({ speaker: transcriptSegments.speakerName, text: transcriptSegments.text })
        .from(transcriptSegments)
        .where(and(eq(transcriptSegments.orgId, orgId), eq(transcriptSegments.classId, classId)))
        .orderBy(asc(transcriptSegments.startSec))
        .limit(2_000);
  const planned = access.syllabus ? await topicNames(orgId, cls.plannedTopicIds, db) : [];
  let transcript = '';
  for (const s of segments) {
    const line = `${s.speaker ?? 'Speaker'}: ${s.text}\n`;
    if (transcript.length + line.length > TRANSCRIPT_CHARS) break;
    transcript += line;
  }
  const included = ctopics.filter((t) => t.included);
  const parts = [
    `Class: ${cls.title}`,
    cls.description ? `Description: ${cls.description}` : '',
    summary?.tldr ? `Summary: ${summary.tldr}` : '',
    included.length
      ? `Topics taught:\n${included
          .map(
            (t) =>
              `- ${t.title}${t.summary ? `: ${t.summary}` : ''}${t.points.length ? `\n  Key points: ${t.points.join('; ')}` : ''}${t.examples.length ? `\n  Examples: ${t.examples.join('; ')}` : ''}`,
          )
          .join('\n')}`
      : planned.length
        ? `Planned topics: ${planned.map((t) => t.name).join(', ')}`
        : '',
    transcript ? `Transcript (excerpt):\n${transcript}` : '',
  ].filter(Boolean);
  const topicList = [
    ...planned,
    ...(access.syllabus
      ? included.flatMap((t) =>
          t.topicId && !planned.some((p) => p.id === t.topicId) ? [{ id: t.topicId, name: t.title }] : [],
        )
      : []),
  ];
  return { label: cls.title, text: parts.join('\n\n'), topics: topicList };
}

export async function topicMaterial(
  orgId: string,
  teacherId: string,
  topicIds: readonly string[],
  weights: Record<string, number> | undefined,
  db: Db = getDb(),
): Promise<SourceMaterial> {
  const access = await materialAccess(orgId, teacherId);
  if (!access.syllabus) throw featureDisabled('syllabus');
  const rows = await db
    .select({
      id: topics.id,
      name: topics.name,
      description: topics.description,
      chapter: chapters.name,
      subject: subjects.name,
    })
    .from(topics)
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .innerJoin(subjects, eq(subjects.id, topics.subjectId))
    .where(and(eq(topics.orgId, orgId), inArray(topics.id, [...topicIds])));
  if (!rows.length) throw notFound('Topic');
  // Only what was said in this teacher's own classes, and only with summaries on.
  const taught = !access.summaries
    ? []
    : await db
        .select({ topicId: classTopics.topicId, summary: classTopics.summary, points: classTopics.points })
        .from(classTopics)
        .innerJoin(classes, eq(classes.id, classTopics.classId))
        .where(
          and(
            eq(classTopics.orgId, orgId),
            eq(classes.teacherId, teacherId),
            inArray(classTopics.topicId, [...topicIds]),
          ),
        )
        .limit(20);
  const text = rows
    .map((t) => {
      const notes = taught.filter((c) => c.topicId === t.id);
      return [
        `Topic: ${t.name} (subject ${t.subject}, chapter ${t.chapter})${weights?.[t.id] !== undefined ? ` — weight ${weights[t.id]}` : ''}`,
        t.description ? `About: ${t.description}` : '',
        ...notes.map((n) => `From class: ${n.summary ?? ''} ${n.points.join('; ')}`.trim()),
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
  return {
    label: rows.map((r) => r.name).join(', '),
    text,
    topics: rows.map((r) => ({ id: r.id, name: r.name })),
  };
}

export function textMaterial(text: string): SourceMaterial {
  const t = text.trim().slice(0, TEXT_CHARS);
  const firstLine = t.split('\n')[0]?.slice(0, 60) ?? 'Pasted text';
  return { label: firstLine, text: `Material from the teacher:\n${t}`, topics: [] };
}

/** The material, cut to what the teacher's AI can read at once (a model on their computer reads less). */
export async function fitMaterial(teacherId: string, material: SourceMaterial): Promise<SourceMaterial> {
  const limit = await inputCharsFor(teacherId, Infinity);
  return material.text.length > limit ? { ...material, text: material.text.slice(0, limit) } : material;
}
