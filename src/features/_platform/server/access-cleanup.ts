import 'server-only';
import { dependenciesOf } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import { enqueue } from '@/lib/jobs';
import { errorForLog, logger } from '@/lib/logger';

/** True when switching `key` off also switches the recording bot off (recording or one of its dependencies). */
export function affectsRecording(key: FeatureKey): boolean {
  return key === 'recording' || dependenciesOf('recording').includes(key);
}

/**
 * Cleanup after someone loses a feature or access (a switch turned off at platform, institute or teacher level, a
 * teacher removed, an account or institute suspended): queues `recording.sweep-bots`, which removes scheduled
 * recording bots that are no longer wanted. Referenced by name (core modules don't import features); the job always
 * runs and only removes bots, so queuing it is safe whatever the switches say. Never throws.
 */
export async function sweepAfterAccessChange(scope: { orgId?: string; teacherId?: string }): Promise<void> {
  try {
    await enqueue('recording.sweep-bots', scope, { orgId: scope.orgId ?? null });
  } catch (error) {
    logger.warn({ err: errorForLog(error), scope }, 'access cleanup: could not queue the bot sweep');
  }
}
