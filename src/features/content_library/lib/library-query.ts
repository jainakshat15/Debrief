import { z } from 'zod';

/**
 * Library filters, sort and view as URL search params (`/teach/library?type=quiz&sort=score`), so a filtered view
 * survives reloads, the back button and sharing a link. Pure and isomorphic: the page parses `searchParams` on the
 * server, the browser writes changes back with `router.replace`.
 */

export const LIBRARY_SORTS = ['new', 'old', 'title', 'used', 'score'] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  new: 'Newest first',
  old: 'Oldest first',
  title: 'Title A–Z',
  used: 'Most shared',
  score: 'Highest average score',
};

export const ALL = 'all';

/** Everything the library view keeps in the URL. `all` (or the default) means "no filter". */
export interface LibraryQuery {
  /** Syllabus tree node: `all` | `none` | `sj:<id>` | `ch:<id>` | `tp:<id>`. */
  node: string;
  q: string;
  type: string;
  batch: string;
  cls: string;
  status: string;
  diff: string;
  source: string;
  sort: LibrarySort;
  view: 'grid' | 'list';
}

export const DEFAULT_LIBRARY_QUERY: LibraryQuery = {
  node: ALL,
  q: '',
  type: ALL,
  batch: ALL,
  cls: ALL,
  status: ALL,
  diff: ALL,
  source: ALL,
  sort: 'new',
  view: 'grid',
};

/** URL key per field (short, readable). */
const KEYS: Record<keyof LibraryQuery, string> = {
  node: 'in',
  q: 'q',
  type: 'type',
  batch: 'batch',
  cls: 'class',
  status: 'status',
  diff: 'level',
  source: 'source',
  sort: 'sort',
  view: 'view',
};

const token = z
  .string()
  .trim()
  .max(80)
  .regex(/^[A-Za-z0-9_:-]+$/);
const node = z.union([z.literal(ALL), z.literal('none'), z.string().regex(/^(sj|ch|tp):[A-Za-z0-9_-]{1,64}$/)]);

const fieldSchemas = {
  node,
  q: z.string().max(200),
  type: token,
  batch: token,
  cls: token,
  status: token,
  diff: token,
  source: token,
  sort: z.enum(LIBRARY_SORTS),
  view: z.enum(['grid', 'list']),
} satisfies Record<keyof LibraryQuery, z.ZodType>;

type RawParams = Record<string, string | string[] | undefined> | URLSearchParams;

function read(params: RawParams, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** Parses search params; anything missing or invalid falls back to its default (never throws). */
export function parseLibraryQuery(params: RawParams): LibraryQuery {
  const out: LibraryQuery = { ...DEFAULT_LIBRARY_QUERY };
  for (const field of Object.keys(KEYS) as (keyof LibraryQuery)[]) {
    const raw = read(params, KEYS[field]);
    if (raw === undefined || raw === '') continue;
    const parsed = fieldSchemas[field].safeParse(raw);
    if (parsed.success) (out as unknown as Record<string, unknown>)[field] = parsed.data;
  }
  return out;
}

/** Search string for a query (defaults left out, stable key order). Empty string when everything is default. */
export function libraryQueryString(query: LibraryQuery): string {
  const sp = new URLSearchParams();
  for (const field of Object.keys(KEYS) as (keyof LibraryQuery)[]) {
    const v = field === 'q' ? query.q.trim() : query[field];
    if (v !== DEFAULT_LIBRARY_QUERY[field] && v !== '') sp.set(KEYS[field], v);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/** The fields of a sortable library row. */
export interface SortableLibraryRow {
  title: string;
  createdAt: string;
  audience: number;
  /** Average of students' best quiz score (%); null for non-quizzes and quizzes nobody finished. */
  averagePercent: number | null;
}

/** Comparator per sort. "Highest average score" puts quizzes without a score (and non-quizzes) last, newest first. */
export function compareLibraryRows(sort: LibrarySort): (a: SortableLibraryRow, b: SortableLibraryRow) => number {
  const newest = (a: SortableLibraryRow, b: SortableLibraryRow) => b.createdAt.localeCompare(a.createdAt);
  switch (sort) {
    case 'old':
      return (a, b) => a.createdAt.localeCompare(b.createdAt);
    case 'title':
      return (a, b) => a.title.localeCompare(b.title);
    case 'used':
      return (a, b) => b.audience - a.audience || newest(a, b);
    case 'score':
      return (a, b) => {
        if (a.averagePercent === null && b.averagePercent === null) return newest(a, b);
        if (a.averagePercent === null) return 1;
        if (b.averagePercent === null) return -1;
        return b.averagePercent - a.averagePercent || newest(a, b);
      };
    default:
      return newest;
  }
}

/**
 * Average of each student's best finished attempt, in whole percent (the same number the quiz results page shows).
 * Attempts still in progress or without a score are ignored; null when nobody has a score.
 */
export function averageBestPercent(
  attempts: readonly { studentId: string; score: number | null; maxScore: number | null; finished: boolean }[],
): number | null {
  const best = new Map<string, number>();
  for (const a of attempts) {
    if (!a.finished || a.score === null || a.maxScore === null || a.maxScore <= 0) continue;
    const p = Math.round((a.score / a.maxScore) * 100);
    best.set(a.studentId, Math.max(best.get(a.studentId) ?? 0, p));
  }
  if (best.size === 0) return null;
  return Math.round([...best.values()].reduce((s, p) => s + p, 0) / best.size);
}
