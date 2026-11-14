'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { FeatureKey } from './keys';

/**
 * Client-side feature flags, hydrated from the server:
 *
 *   // in a server layout (behind <Suspense>)
 *   const ctx = await getTeacherContext();
 *   <FeaturesProvider features={[...ctx.features]}>{children}</FeaturesProvider>
 *
 *   // in a client component
 *   const canQuiz = useFeature('quizzes');
 *
 * This only hides UI. Server actions and routes enforce features on their own.
 */
const FeaturesContext = createContext<ReadonlySet<FeatureKey> | null>(null);

export function FeaturesProvider({
  features,
  children,
}: {
  features: readonly FeatureKey[];
  children: ReactNode;
}) {
  const set = useMemo(() => new Set(features), [features]);
  return <FeaturesContext value={set}>{children}</FeaturesContext>;
}

/** The effective feature set (empty outside a provider). */
export function useFeatures(): ReadonlySet<FeatureKey> {
  return useContext(FeaturesContext) ?? EMPTY;
}

export function useFeature(key: FeatureKey): boolean {
  return useFeatures().has(key);
}

/** Client-side gate for small UI bits inside client components. */
export function ClientFeatureGate({
  feature,
  children,
  fallback = null,
}: {
  feature: FeatureKey;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return useFeature(feature) ? <>{children}</> : <>{fallback}</>;
}

const EMPTY: ReadonlySet<FeatureKey> = new Set();
