import { and, eq, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { notFound } from '@/lib/errors';

/**
 * Tenant-scoping helpers. Every query on a tenant table filters by `orgId`:
 *
 *   db.select().from(classes).where(inOrg(classes, ctx.orgId, eq(classes.id, id)))
 *
 * Rows that are not in the caller's org are reported as NOT_FOUND (never FORBIDDEN) so ids don't leak.
 */
export function inOrg<T extends { orgId: AnyPgColumn }>(
  table: T,
  orgId: string,
  ...conditions: (SQL | undefined)[]
): SQL {
  const all = [eq(table.orgId, orgId), ...conditions].filter((c): c is SQL => c !== undefined);
  // `and` of at least one condition is always defined.
  return and(...all) as SQL;
}

/** Returns the row or throws NOT_FOUND(entity). */
export function requireRow<T>(row: T | undefined | null, entity: string): T {
  if (row === undefined || row === null) throw notFound(entity);
  return row;
}

/** Throws NOT_FOUND unless `row` exists and belongs to `orgId`. */
export function assertInOrg<T extends { orgId: string }>(
  row: T | undefined | null,
  orgId: string,
  entity: string,
): T {
  if (!row || row.orgId !== orgId) throw notFound(entity);
  return row;
}

/** First element or undefined (for `.limit(1)` selects). */
export function first<T>(rows: readonly T[]): T | undefined {
  return rows[0];
}
