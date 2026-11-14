import 'server-only';

/**
 * Server entry for feature checks. Client components import `@/lib/features/client` (FeaturesProvider, useFeature)
 * and `@/lib/features/keys` / `catalog` / `types` (pure) instead of this file.
 */
export * from './keys';
export * from './catalog';
export type * from './types';
export * from './resolve';
export * from './engine';
export { FeatureGate, type FeatureGateProps } from './feature-gate';
