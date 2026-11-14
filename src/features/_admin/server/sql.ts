import 'server-only';
import type { SQL } from 'drizzle-orm';
import type { Db } from '@/lib/db';

/**
 * Runs raw SQL and returns its rows on both drivers (postgres.js returns an array, PGlite returns `{ rows }`).
 * Callers validate or coerce the row shape they asked for.
 */
export async function queryRows<T extends Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const result: unknown = await db.execute(query);
  if (Array.isArray(result)) return result as T[];
  if (typeof result === 'object' && result !== null && 'rows' in result && Array.isArray(result.rows)) {
    return result.rows as T[];
  }
  return [];
}

/** Numbers come back as strings for bigint/numeric columns; coerce safely. */
export function num(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}
