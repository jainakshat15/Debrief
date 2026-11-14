/**
 * Syllabus outlines (pure, isomorphic): a subject's chapters and topics as the editor and the AI import see them.
 * Ids are present for rows that exist in the database and absent for new rows.
 */

export interface OutlineTopic {
  id?: string;
  name: string;
}

export interface OutlineChapter {
  id?: string;
  name: string;
  topics: OutlineTopic[];
}

export const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export type DiffStatus = 'new' | 'existing';

export interface DiffChapter {
  name: string;
  status: DiffStatus;
  id?: string;
  topics: { name: string; status: DiffStatus; id?: string }[];
}

export interface OutlineDiff {
  chapters: DiffChapter[];
  /** Existing chapters the proposal doesn't mention (they are kept). */
  untouched: string[];
  newChapters: number;
  newTopics: number;
  existingTopics: number;
}

/**
 * Compares a proposed outline (from AI) with the existing one. Names match case- and space-insensitively.
 * Nothing existing is ever removed by an import: existing rows are matched, new ones are added.
 */
export function diffOutline(existing: readonly OutlineChapter[], proposed: readonly OutlineChapter[]): OutlineDiff {
  const byName = new Map(existing.map((c) => [normalizeName(c.name), c]));
  const mentioned = new Set<string>();
  let newChapters = 0;
  let newTopics = 0;
  let existingTopics = 0;
  const chapters: DiffChapter[] = [];
  for (const p of proposed) {
    const key = normalizeName(p.name);
    if (!key || mentioned.has(key)) continue;
    mentioned.add(key);
    const match = byName.get(key);
    if (!match) newChapters++;
    const known = new Map((match?.topics ?? []).map((t) => [normalizeName(t.name), t]));
    const seen = new Set<string>();
    const topics: DiffChapter['topics'] = [];
    for (const t of p.topics) {
      const tk = normalizeName(t.name);
      if (!tk || seen.has(tk)) continue;
      seen.add(tk);
      const m = known.get(tk);
      if (m) existingTopics++;
      else newTopics++;
      topics.push(m ? { name: m.name, status: 'existing', id: m.id } : { name: t.name.trim(), status: 'new' });
    }
    chapters.push(
      match
        ? { name: match.name, status: 'existing', id: match.id, topics }
        : { name: p.name.trim(), status: 'new', topics },
    );
  }
  const untouched = existing.filter((c) => !mentioned.has(normalizeName(c.name))).map((c) => c.name);
  return { chapters, untouched, newChapters, newTopics, existingTopics };
}

/** Merges a diff into the existing outline: existing order first, new topics appended, new chapters at the end. */
export function mergeOutline(existing: readonly OutlineChapter[], diff: OutlineDiff): OutlineChapter[] {
  const out: OutlineChapter[] = existing.map((c) => ({ ...c, topics: [...c.topics] }));
  for (const d of diff.chapters) {
    const target = d.status === 'existing' ? out.find((c) => normalizeName(c.name) === normalizeName(d.name)) : undefined;
    const fresh = d.topics.filter((t) => t.status === 'new').map((t) => ({ name: t.name }));
    if (target) target.topics.push(...fresh);
    else out.push({ name: d.name, topics: d.topics.map((t) => (t.id ? { id: t.id, name: t.name } : { name: t.name })) });
  }
  return out;
}

export interface SavePlan {
  chapters: { id?: string; name: string; position: number; topics: { id?: string; name: string; position: number }[] }[];
  archiveChapterIds: string[];
  archiveTopicIds: string[];
}

/**
 * What saving an edited outline does: rows keep their ids (rename + reorder), rows without ids are created, rows
 * that disappeared are archived (never deleted — classes and content stay linked to them).
 */
export function planOutlineSave(existing: readonly OutlineChapter[], draft: readonly OutlineChapter[]): SavePlan {
  const keptChapters = new Set(draft.flatMap((c) => (c.id ? [c.id] : [])));
  const keptTopics = new Set(draft.flatMap((c) => c.topics.flatMap((t) => (t.id ? [t.id] : []))));
  return {
    chapters: draft
      .filter((c) => c.name.trim())
      .map((c, i) => ({
        ...(c.id ? { id: c.id } : {}),
        name: c.name.trim(),
        position: i,
        topics: c.topics
          .filter((t) => t.name.trim())
          .map((t, j) => ({ ...(t.id ? { id: t.id } : {}), name: t.name.trim(), position: j })),
      })),
    archiveChapterIds: existing.flatMap((c) => (c.id && !keptChapters.has(c.id) ? [c.id] : [])),
    archiveTopicIds: existing.flatMap((c) => c.topics.flatMap((t) => (t.id && !keptTopics.has(t.id) ? [t.id] : []))),
  };
}

export function countTopics(outline: readonly OutlineChapter[]) {
  return outline.reduce((n, c) => n + c.topics.length, 0);
}
