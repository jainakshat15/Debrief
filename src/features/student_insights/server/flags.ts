import 'server-only';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { studentFlags } from '@/db/schema';
import { getDb, withTransaction } from '@/lib/db';
import { assessRisk } from '../risk';
import { loadThresholds, riskInputs, type InsightScope } from './data';

export type FlagRow = typeof studentFlags.$inferSelect;

/**
 * Recomputes the falling-behind flags of one teacher's students (idempotent).
 * - behind and no live flag → open a flag;
 * - behind with an open flag → refresh score and reasons;
 * - behind with a dismissed flag → keep it dismissed until the snooze ends, then reopen;
 * - not behind → resolve any live flag.
 */
export async function computeFlags(scope: InsightScope, now = new Date()) {
  const db = getDb();
  const thresholds = await loadThresholds(scope.teacherId, db);
  const rows = await riskInputs(scope, now, db);
  const live = await db
    .select()
    .from(studentFlags)
    .where(
      and(
        eq(studentFlags.orgId, scope.orgId),
        eq(studentFlags.teacherId, scope.teacherId),
        eq(studentFlags.kind, 'falling_behind'),
        ne(studentFlags.status, 'resolved'),
      ),
    );
  const liveByStudent = new Map(live.map((f) => [f.studentId, f]));
  let opened = 0;
  let resolved = 0;
  await withTransaction(async (tx) => {
    for (const { student, input } of rows) {
      const risk = assessRisk(input, thresholds);
      const flag = liveByStudent.get(student.id);
      liveByStudent.delete(student.id);
      if (!risk.flagged) {
        if (flag) {
          await tx
            .update(studentFlags)
            .set({ status: 'resolved', resolvedAt: now, riskScore: risk.score, reasons: risk.reasons, computedAt: now })
            .where(eq(studentFlags.id, flag.id));
          resolved++;
        }
        continue;
      }
      if (!flag) {
        await tx.insert(studentFlags).values({
          orgId: scope.orgId,
          studentId: student.id,
          teacherId: scope.teacherId,
          kind: 'falling_behind',
          status: 'open',
          riskScore: risk.score,
          reasons: risk.reasons,
          computedAt: now,
        });
        opened++;
        continue;
      }
      const snoozeOver = flag.status === 'dismissed' && flag.snoozedUntil && flag.snoozedUntil.getTime() <= now.getTime();
      await tx
        .update(studentFlags)
        .set({
          riskScore: risk.score,
          reasons: risk.reasons,
          computedAt: now,
          ...(snoozeOver ? { status: 'open' as const, dismissedAt: null, dismissedById: null, snoozedUntil: null } : {}),
        })
        .where(eq(studentFlags.id, flag.id));
      if (snoozeOver) opened++;
    }
    // Students no longer taught by this teacher: resolve their flags.
    const gone = [...liveByStudent.values()].map((f) => f.id);
    if (gone.length) {
      await tx
        .update(studentFlags)
        .set({ status: 'resolved', resolvedAt: now })
        .where(inArray(studentFlags.id, gone));
      resolved += gone.length;
    }
  });
  return { students: rows.length, opened, resolved };
}

/** Live (open) falling-behind flags, riskiest first. */
export async function openFlags(scope: Pick<InsightScope, 'orgId' | 'teacherId'>) {
  const rows = await getDb()
    .select()
    .from(studentFlags)
    .where(
      and(
        eq(studentFlags.orgId, scope.orgId),
        eq(studentFlags.teacherId, scope.teacherId),
        eq(studentFlags.status, 'open'),
      ),
    );
  return rows.sort((a, b) => b.riskScore - a.riskScore);
}

export async function liveFlags(scope: Pick<InsightScope, 'orgId' | 'teacherId'>) {
  return getDb()
    .select()
    .from(studentFlags)
    .where(
      and(
        eq(studentFlags.orgId, scope.orgId),
        eq(studentFlags.teacherId, scope.teacherId),
        ne(studentFlags.status, 'resolved'),
      ),
    );
}
