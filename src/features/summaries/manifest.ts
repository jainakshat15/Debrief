import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.summaries,
  classTabs: [
    {
      id: 'summaries.summary',
      label: 'Summary',
      order: 10,
      audience: 'teacher',
      component: () => import('./summary-tab.contribution'),
    },
    {
      id: 'summaries.summary-student',
      label: 'Summary',
      order: 10,
      audience: 'student',
      component: () => import('./summary-tab.contribution'),
    },
  ],
  dashboardWidgets: [
    {
      id: 'summaries.classes-to-review',
      kind: 'counter',
      order: 20,
      load: () => import('./classes-to-review.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
