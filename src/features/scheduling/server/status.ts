import 'server-only';
import { and, eq } from 'drizzle-orm';
import { classes, type ClassStatus } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { conflict, notFound } from '@/lib/errors';
import { canTransition } from '../lib/status';

export interface MarkClassStatusInput {
  orgId: string;
  classId: string;
  to: ClassStatus;
  /** Stored in `failureReason` when moving to `failed`. */
  reason?: string;
  /** Sets `endedAt` (defaults to now when moving to processing/completed from a live state). */
  endedAt?: Date;
  /** Expected current status(es); the update is skipped with CONFLICT when the row moved on (optimistic). */
  from?: readonly ClassStatus[];
  db?: Db;
}

/**
 * The one way any feature changes a class's status (recording bot, uploads, summaries review, auto-complete).
 * Validates the transition (see `CLASS_TRANSITIONS`), is scoped by `orgId`, idempotent (same status → no-op) and safe
 * under concurrent webhooks (compare-and-set on the current status). System-level: callers authorize first
 * (a job re-checks its feature, an action checks the teacher owns the class).
 */
export async function markClassStatus(input: MarkClassStatusInput) {
  const db = input.db ?? getDb();
  const [row] = await db
    .select({ status: classes.status, endedAt: classes.endedAt })
    .from(classes)
    .where(and(eq(classes.id, input.classId), eq(classes.orgId, input.orgId)))
    .limit(1);
  if (!row) throw notFound('Class');
  if (input.from && !input.from.includes(row.status)) {
    throw conflict(`The class is ${row.status.replace('_', ' ')}, not ${input.from.join(' or ')}.`);
  }
  if (row.status === input.to) return { changed: false, status: row.status };
  if (!canTransition(row.status, input.to)) {
    throw conflict(`A ${row.status.replace('_', ' ')} class can't become ${input.to.replace('_', ' ')}.`);
  }
  const now = new Date();
  const updated = await db
    .update(classes)
    .set({
      status: input.to,
      failureReason: input.to === 'failed' ? (input.reason ?? 'Something went wrong') : null,
      cancelledAt: input.to === 'cancelled' ? now : input.to === 'scheduled' ? null : undefined,
      endedAt:
        input.endedAt ??
        ((input.to === 'processing' || input.to === 'completed') && !row.endedAt ? now : undefined),
    })
    .where(and(eq(classes.id, input.classId), eq(classes.orgId, input.orgId), eq(classes.status, row.status)))
    .returning({ status: classes.status });
  if (updated.length === 0) throw conflict('The class changed at the same time. Try again.');
  return { changed: true, status: input.to };
}
