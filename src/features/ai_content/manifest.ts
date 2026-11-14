import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

/** No nav of its own: this feature adds options inside other features' screens (gate them with <FeatureGate>). */
export const manifest = {
  ...FEATURE_CATALOG.ai_content,
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
