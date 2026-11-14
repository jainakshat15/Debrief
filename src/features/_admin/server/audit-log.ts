import 'server-only';
import { and, desc, eq, gte, like, lt, sql, type SQL } from 'drizzle-orm';
import { auditLog, organizations, users } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';

export interface AuditRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  diff: Record<string, unknown> | null;
  actorId: string | null;
  actorName: string | null;
  orgName: string | null;
  createdAt: Date;
}

export interface AuditFilter {
  /** Action prefix, e.g. "feature." or "user.suspended". */
  action?: string;
  actorId?: string;
  targetType?: string;
  from?: Date;
  to?: Date;
}

export async function listAudit(
  filter: AuditFilter & { limit: number; offset: number },
  db: Db = getDb(),
): Promise<{ rows: AuditRow[]; total: number }> {
  const conds: (SQL | undefined)[] = [
    filter.action
      ? like(auditLog.action, `${filter.action.replace(/[%_\\]/g, (c) => `\\${c}`)}%`)
      : undefined,
    filter.actorId ? eq(auditLog.actorId, filter.actorId) : undefined,
    filter.targetType ? eq(auditLog.targetType, filter.targetType) : undefined,
    filter.from ? gte(auditLog.createdAt, filter.from) : undefined,
    filter.to ? lt(auditLog.createdAt, filter.to) : undefined,
  ];
  const where = and(...conds.filter((c): c is SQL => c !== undefined));
  const [rows, [t]] = await Promise.all([
    db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        targetType: auditLog.targetType,
        targetId: auditLog.targetId,
        diff: auditLog.diff,
        actorId: auditLog.actorId,
        actorName: users.name,
        orgName: organizations.name,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .leftJoin(organizations, eq(organizations.id, auditLog.orgId))
      .where(where)
      .orderBy(desc(auditLog.createdAt))
      .limit(filter.limit)
      .offset(filter.offset),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(where),
  ]);
  return { rows, total: t?.n ?? 0 };
}

/** Distinct action areas and admins who acted (filter options). */
export async function auditFilterOptions(db: Db = getDb()) {
  const [areas, actors, types] = await Promise.all([
    db
      .selectDistinct({ area: sql<string>`split_part(${auditLog.action}, '.', 1)` })
      .from(auditLog)
      .orderBy(sql`1`)
      .limit(50),
    db
      .selectDistinct({ id: users.id, name: users.name })
      .from(auditLog)
      .innerJoin(users, eq(users.id, auditLog.actorId))
      .orderBy(users.name)
      .limit(200),
    db.selectDistinct({ type: auditLog.targetType }).from(auditLog).orderBy(auditLog.targetType).limit(50),
  ]);
  return { areas: areas.map((a) => a.area), actors, targetTypes: types.map((t) => t.type) };
}
