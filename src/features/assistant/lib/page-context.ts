import { z } from 'zod';

/**
 * Where the teacher is when they ask: the client derives this from the URL and sends it with every message, so the
 * assistant can answer "this class" and the suggestion chips fit the page. Isomorphic and pure.
 */
export const PAGE_KINDS = [
  'dashboard',
  'classes',
  'class',
  'calendar',
  'planner',
  'syllabus',
  'assignments',
  'assignment',
  'grading',
  'students',
  'student',
  'messages',
  'library',
  'content',
  'quizzes',
  'quiz',
  'batches',
  'batch',
  'notifications',
  'settings',
  'other',
] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

const ENTITY_ID = /^[a-z]{2,4}_[0-9A-Za-z_-]{4,60}$/;

export const pageContextSchema = z.object({
  path: z
    .string()
    .max(200)
    .regex(/^\/[A-Za-z0-9/_\-.]*$/),
  page: z.enum(PAGE_KINDS),
  entityId: z.string().regex(ENTITY_ID).nullable(),
});
export type PageContext = z.infer<typeof pageContextSchema>;

/** Section → [list page, detail page]. */
const SECTIONS: Record<string, [PageKind, PageKind]> = {
  classes: ['classes', 'class'],
  calendar: ['calendar', 'calendar'],
  planner: ['planner', 'planner'],
  syllabus: ['syllabus', 'syllabus'],
  assignments: ['assignments', 'assignment'],
  grading: ['grading', 'grading'],
  students: ['students', 'student'],
  messages: ['messages', 'messages'],
  library: ['library', 'content'],
  quizzes: ['quizzes', 'quiz'],
  batches: ['batches', 'batch'],
  notifications: ['notifications', 'notifications'],
  settings: ['settings', 'settings'],
};

export function pageContextFrom(pathname: string): PageContext {
  const clean = (pathname.split(/[?#]/)[0] ?? '/').replace(/[^A-Za-z0-9/_\-.]/g, '').slice(0, 200) || '/';
  const parts = clean.split('/').filter(Boolean);
  if (parts[0] !== 'teach') return { path: clean, page: 'other', entityId: null };
  if (parts.length === 1) return { path: clean, page: 'dashboard', entityId: null };
  const section = SECTIONS[parts[1] ?? ''];
  if (!section) return { path: clean, page: 'other', entityId: null };
  const id = parts[2];
  if (id && ENTITY_ID.test(id)) return { path: clean, page: section[1], entityId: id };
  return { path: clean, page: section[0], entityId: null };
}

const PAGE_LABEL: Record<PageKind, string> = {
  dashboard: 'their dashboard (home)',
  classes: 'the classes list',
  class: 'a class page',
  calendar: 'the calendar',
  planner: 'the class planner',
  syllabus: 'the syllabus',
  assignments: 'the assignments list',
  assignment: 'an assignment page',
  grading: 'the grading queue',
  students: 'the students list',
  student: 'a student profile',
  messages: 'messages',
  library: 'the content library',
  content: 'a content item',
  quizzes: 'the quizzes list',
  quiz: 'a quiz page',
  batches: 'the batches list',
  batch: 'a batch page',
  notifications: 'notifications',
  settings: 'settings',
  other: 'a page',
};

/** One sentence for the system prompt. */
export function describePage(page: PageContext): string {
  const where = PAGE_LABEL[page.page];
  return page.entityId
    ? `The teacher is on ${where} (${page.path}); "this" most likely means id ${page.entityId}.`
    : `The teacher is on ${where} (${page.path}).`;
}
