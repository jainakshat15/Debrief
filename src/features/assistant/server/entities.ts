import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import {
  assignments,
  batches,
  chapters,
  classes,
  contentItems,
  plans,
  students,
  subjects,
  topics,
} from '@/db/schema';
import type { Db } from '@/lib/db';
import type { ActionDetail } from '../lib/types';

/**
 * Trusted details for confirm cards: the ids inside a proposed action (batch, students, class…) resolved to names
 * from the database, scoped to the teacher's workspace. The card shows these instead of anything the model wrote,
 * so a wrong or foreign id is visible ("Not in this workspace") before the teacher presses Do it.
 */
const KINDS = {
  bat: 'Batch',
  stu: 'Student',
  cls: 'Class',
  asg: 'Assignment',
  cnt: 'Content',
  pln: 'Plan',
  sub: 'Subject',
  chp: 'Chapter',
  top: 'Topic',
} as const;
type Prefix = keyof typeof KINDS;

const ID = /^([a-z]{2,4})_[0-9A-Za-z_-]{4,60}$/;

function idsIn(value: unknown, out: Map<string, Prefix>, depth = 0): void {
  if (depth > 4 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    const m = ID.exec(value);
    if (m?.[1] && m[1] in KINDS) out.set(value, m[1] as Prefix);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value.slice(0, 200)) idsIn(v, out, depth + 1);
    return;
  }
  if (typeof value === 'object') for (const v of Object.values(value)) idsIn(v, out, depth + 1);
}

/** id → name for every known id in the inputs (missing = not in this workspace). */
export async function resolveNames(orgId: string, inputs: unknown[], db: Db): Promise<Map<string, string>> {
  const found = new Map<string, Prefix>();
  for (const input of inputs) idsIn(input, found);
  const byKind = new Map<Prefix, string[]>();
  for (const [id, kind] of found) byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
  const names = new Map<string, string>();
  const add = (rows: { id: string; name: string }[]) => rows.forEach((r) => names.set(r.id, r.name));
  await Promise.all(
    [...byKind.entries()].map(async ([kind, ids]) => {
      switch (kind) {
        case 'bat':
          return add(
            await db
              .select({ id: batches.id, name: batches.name })
              .from(batches)
              .where(and(eq(batches.orgId, orgId), inArray(batches.id, ids))),
          );
        case 'stu':
          return add(
            await db
              .select({ id: students.id, name: students.name })
              .from(students)
              .where(and(eq(students.orgId, orgId), inArray(students.id, ids))),
          );
        case 'cls':
          return add(
            await db
              .select({ id: classes.id, name: classes.title })
              .from(classes)
              .where(and(eq(classes.orgId, orgId), inArray(classes.id, ids))),
          );
        case 'asg':
          return add(
            await db
              .select({ id: assignments.id, name: assignments.title })
              .from(assignments)
              .where(and(eq(assignments.orgId, orgId), inArray(assignments.id, ids))),
          );
        case 'cnt':
          return add(
            await db
              .select({ id: contentItems.id, name: contentItems.title })
              .from(contentItems)
              .where(and(eq(contentItems.orgId, orgId), inArray(contentItems.id, ids))),
          );
        case 'pln':
          return add(
            await db
              .select({ id: plans.id, name: plans.name })
              .from(plans)
              .where(and(eq(plans.orgId, orgId), inArray(plans.id, ids))),
          );
        case 'sub':
          return add(
            await db
              .select({ id: subjects.id, name: subjects.name })
              .from(subjects)
              .where(and(eq(subjects.orgId, orgId), inArray(subjects.id, ids))),
          );
        case 'chp':
          return add(
            await db
              .select({ id: chapters.id, name: chapters.name })
              .from(chapters)
              .where(and(eq(chapters.orgId, orgId), inArray(chapters.id, ids))),
          );
        case 'top':
          return add(
            await db
              .select({ id: topics.id, name: topics.name })
              .from(topics)
              .where(and(eq(topics.orgId, orgId), inArray(topics.id, ids))),
          );
      }
    }),
  );
  return names;
}

function list(names: string[]): string {
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ');
}

/** Card lines for one action input, grouped by kind ("Batch: DSA Batch 7", "Students: Sneha, Aarav"). */
export function detailsFor(input: unknown, names: Map<string, string>): ActionDetail[] {
  const found = new Map<string, Prefix>();
  idsIn(input, found);
  const groups = new Map<Prefix, { known: string[]; missing: number }>();
  for (const [id, kind] of found) {
    const g = groups.get(kind) ?? { known: [], missing: 0 };
    const name = names.get(id);
    if (name) g.known.push(name);
    else g.missing += 1;
    groups.set(kind, g);
  }
  const out: ActionDetail[] = [];
  for (const [kind, g] of groups) {
    const total = g.known.length + g.missing;
    const label = total > 1 ? `${KINDS[kind]}${kind === 'cls' ? 'es' : 's'}` : KINDS[kind];
    if (g.known.length) out.push({ label, value: list(g.known) });
    if (g.missing) {
      out.push({
        label,
        value: `${g.missing === 1 ? 'One is' : `${g.missing} are`} not in this workspace`,
        warn: true,
      });
    }
  }
  return out;
}
