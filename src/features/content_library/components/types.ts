/**
 * Plain, serialisable shapes passed from the library's server pages to its client components (dates as ISO strings).
 */
import type { ContentType } from '@/db/schema/content';
import type { LibraryStatus } from '../lib/content-types';

export interface LibraryFlags {
  difficultyOn: boolean;
  quizzesOn: boolean;
  aiOn: boolean;
  assignmentsOn: boolean;
  /** Students have their own pages, so a link to one works. */
  portalOn: boolean;
}

export interface LibraryItemDTO {
  id: string;
  type: ContentType;
  title: string;
  source: 'ai' | 'upload' | 'manual';
  status: LibraryStatus;
  difficulty: 'easy' | 'medium' | 'hard' | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  topicNames: string[];
  classId: string | null;
  classTitle: string | null;
  phase: 'pre' | 'post' | null;
  batches: { id: string; name: string }[];
  audience: number;
  done: number;
  opened: number;
  count: number | null;
  /** Quizzes: average of students' best score (%); null otherwise. */
  averagePercent: number | null;
  generating: 'queued' | 'running' | 'failed' | 'skipped' | null;
  createdAt: string;
}

/**
 * An assignment listed in the library next to content (as in the prototype), when `assignments` is on. Same shape as
 * a content row where it overlaps, so filters and sorts treat both alike; opens the assignment's own pages.
 */
export interface LibraryAssignmentDTO extends Omit<
  LibraryItemDTO,
  'type' | 'source' | 'phase' | 'count' | 'generating'
> {
  type: 'assignment';
  source: 'manual';
  phase: null;
  count: null;
  generating: null;
  closed: boolean;
  /** Handed in and waiting for a mark. */
  toGrade: number;
  marks: number;
  dueAt: string | null;
  files: number;
  material: number;
}

/** One library row: a content item or an assignment. */
export type LibraryRowDTO = LibraryItemDTO | LibraryAssignmentDTO;

export interface SyllabusDTO {
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
  }[];
}

export interface ClassDTO {
  id: string;
  title: string;
  startsAt: string;
  status: string;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
}

export interface BatchDTO {
  id: string;
  name: string;
  students: { id: string; name: string; email: string; hasAccount: boolean }[];
}

/** Where a new item goes (from the Create menu's context). */
export interface CreateContext {
  classId?: string | null;
  subjectId?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
}

/** Builds a query string from a create context. */
export function contextQuery(ctx: CreateContext, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(extra);
  if (ctx.classId) params.set('classId', ctx.classId);
  if (ctx.subjectId) params.set('subjectId', ctx.subjectId);
  if (ctx.chapterId) params.set('chapterId', ctx.chapterId);
  if (ctx.topicId) params.set('topicId', ctx.topicId);
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Where to open an item: quizzes have their own pages. */
export function itemHref(item: { id: string; type: ContentType }): string {
  return item.type === 'quiz' ? `/teach/quizzes/${item.id}` : `/teach/library/${item.id}`;
}

export function editHref(item: { id: string; type: ContentType }): string {
  return item.type === 'quiz' ? `/teach/quizzes/${item.id}/edit` : `/teach/library/${item.id}/edit`;
}

export function formatShortDate(iso: string | null, timeZone?: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
}

/** What to tell students about shared content on WhatsApp; dates only when they are the same for everyone. */
export function shareNote(
  isQuiz: boolean,
  shares: readonly { opensAt: string | null; dueAt: string | null }[],
  timeZone: string,
  now = Date.now(),
): string {
  const same = (key: 'opensAt' | 'dueAt') =>
    shares.every((s) => s[key] === shares[0]?.[key]) ? (shares[0]?.[key] ?? null) : null;
  const opens = same('opensAt');
  const due = same('dueAt');
  return [
    isQuiz ? 'A quiz for you on Debrief.' : 'New class material for you on Debrief.',
    opens && Date.parse(opens) > now ? `Opens ${formatShortDate(opens, timeZone)}.` : '',
    due && Date.parse(due) > now ? `${isQuiz ? 'Closes' : 'Due'} ${formatShortDate(due, timeZone)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(iso),
  );
}
