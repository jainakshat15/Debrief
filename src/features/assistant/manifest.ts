import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

/** The assistant has no nav page: the shell renders its launcher when the feature is effective. */
export const manifest = {
  ...FEATURE_CATALOG.assistant,
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
