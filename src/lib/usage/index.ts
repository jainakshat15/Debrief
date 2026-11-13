import 'server-only';
import { usageEvents, type UsageRole } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { isFeatureKey } from '@/lib/features/keys';
import { errorForLog, logger } from '@/lib/logger';

/** Event names are "<feature>.<verb>" (or "platform.<verb>" for core events), snake_case. */
export const USAGE_EVENT_RE = /^[a-z_]+\.[a-z_]+$/;

/** Anything that identifies the actor: a TeacherContext, StudentContext, AdminContext or an explicit object. */
export type UsageActor =
  | { kind: 'teacher'; userId: string; orgId: string }
  | { kind: 'student'; userId: string }
  | { kind: 'admin'; userId: string }
  | { kind: 'system' }
  | {
      kind: 'explicit';
      userId: string | null;
      role: UsageRole;
      orgId: string | null;
      teacherId: string | null;
    };

export interface TrackOptions {
  /** Workspace the event belongs to (required for student events to attribute them). */
  orgId?: string | null;
  /** Teacher the event is attributed to (students' events → their teacher). */
  teacherId?: string | null;
  /** Numeric amount (e.g. recording minutes). Default 1. */
  quantity?: number;
  db?: Db;
}

/**
 * Records a usage event for the admin dashboard. Append-only; never throws (failures are logged) so tracking can't
 * break a user flow.
 *
 *   await track(ctx, 'quizzes.created', { questionCount: 10 });
 *   await track(studentCtx, 'quizzes.attempt_submitted', {}, { orgId, teacherId });
 */
export async function track(
  actor: UsageActor,
  event: string,
  props: Record<string, unknown> = {},
  options: TrackOptions = {},
): Promise<void> {
  if (!USAGE_EVENT_RE.test(event)) {
    logger.warn({ event }, 'usage: invalid event name, dropped');
    return;
  }
  const prefix = event.slice(0, event.indexOf('.'));
  const feature = isFeatureKey(prefix) ? prefix : null;
  let userId: string | null = null;
  let role: UsageRole = 'system';
  let orgId: string | null = options.orgId ?? null;
  let teacherId: string | null = options.teacherId ?? null;
  switch (actor.kind) {
    case 'teacher':
      userId = actor.userId;
      role = 'teacher';
      orgId ??= actor.orgId;
      teacherId ??= actor.userId;
      break;
    case 'student':
      userId = actor.userId;
      role = 'student';
      break;
    case 'admin':
      userId = actor.userId;
      role = 'admin';
      break;
    case 'explicit':
      userId = actor.userId;
      role = actor.role;
      orgId ??= actor.orgId;
      teacherId ??= actor.teacherId;
      break;
    case 'system':
      break;
  }
  try {
    await (options.db ?? getDb()).insert(usageEvents).values({
      event,
      feature,
      userId,
      role,
      orgId,
      teacherId,
      quantity: Math.max(0, Math.round(options.quantity ?? 1)),
      props,
    });
  } catch (error) {
    logger.error({ event, err: errorForLog(error) }, 'usage: failed to record event');
  }
}
