import 'server-only';
import type { ReactNode } from 'react';
import { getStudentContext, getTeacherContext, teachingWorkspaces, getOptionalViewer } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isFeatureEnabledFor, studentFeaturesFor, type FeatureScope } from './engine';
import type { FeatureKey } from './keys';

export interface FeatureGateProps {
  feature: FeatureKey;
  children: ReactNode;
  /** Rendered when the feature is off. Default: nothing (no visible trace). */
  fallback?: ReactNode;
  /** The context to check (recommended): a TeacherContext or StudentContext you already loaded. */
  scope?: FeatureScope;
  /**
   * Check against the teacher who owns a resource instead (e.g. on a student class page):
   * `audience: 'student'` uses that teacher's student-side features.
   */
  owner?: { teacherId: string; orgId: string; audience: 'teacher' | 'student' };
}

/**
 * Server component that renders `children` only when `feature` is effective.
 * Without `scope`/`owner` it uses the active teacher context, falling back to the student context.
 * Must sit behind <Suspense> when it has to read the session (cacheComponents).
 */
export async function FeatureGate({ feature, children, fallback = null, scope, owner }: FeatureGateProps) {
  const enabled = await isGateOpen(feature, scope, owner);
  return <>{enabled ? children : fallback}</>;
}

async function isGateOpen(
  feature: FeatureKey,
  scope: FeatureScope | undefined,
  owner: FeatureGateProps['owner'],
): Promise<boolean> {
  if (scope) return scope.features.has(feature);
  if (owner) {
    if (owner.audience === 'student') return (await studentFeaturesFor(owner)).features.has(feature);
    return isFeatureEnabledFor(owner, feature);
  }
  const viewer = await getOptionalViewer();
  if (!viewer) return false;
  try {
    if (teachingWorkspaces(viewer).length > 0) return (await getTeacherContext()).features.has(feature);
    return (await getStudentContext()).features.has(feature);
  } catch (error) {
    if (isAppError(error)) return false;
    throw error;
  }
}
