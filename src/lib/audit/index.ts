import 'server-only';
import { auditLog } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';

export interface AuditActor {
  userId: string | null;
  orgId?: string | null;
  requestId?: string;
  ip?: string | null;
}

/**
 * Records an admin or settings change. Call inside the same transaction as the change (pass `db: tx`).
 *
 *   await audit({ userId: ctx.userId }, 'feature.status_changed', { type: 'feature', id: 'quizzes' },
 *               { from: 'beta', to: 'on' }, { db: tx });
 */
export async function audit(
  actor: AuditActor,
  action: string,
  target: { type: string; id?: string | null },
  diff?: Record<string, unknown>,
  options: { db?: Db } = {},
): Promise<void> {
  await (options.db ?? getDb()).insert(auditLog).values({
    actorId: actor.userId,
    orgId: actor.orgId ?? null,
    action,
    targetType: target.type,
    targetId: target.id ?? null,
    diff: diff ?? null,
    requestId: actor.requestId ?? null,
    ip: actor.ip ?? null,
  });
}

/** Shallow diff of changed keys: { key: { from, to } }. */
export function diffOf<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(after)) {
    if (JSON.stringify(before[k]) !== JSON.stringify(v)) out[k] = { from: before[k] ?? null, to: v ?? null };
  }
  return out;
}
