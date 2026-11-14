import 'server-only';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { memberships, users } from '@/db/schema';
import type { Db } from '@/lib/db';

/**
 * Subquery: ids of active teachers (an active `teacher` membership in any workspace, account not suspended).
 * Use with `inArray(col, activeTeacherIds(db))` or `.as('t')`.
 */
export function activeTeacherIds(db: Db) {
  return db
    .selectDistinct({ id: sql<string>`${memberships.userId}`.as('id') })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.role, 'teacher'), eq(memberships.status, 'active'), isNull(users.disabledAt)));
}
