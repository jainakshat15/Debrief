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
      id: 'summaries.action-items',
      label: 'Action items',
      order: 15,
      audience: 'teacher',
      // Once the class happened: the AI suggests items with the summary, the teacher can add their own.
      statuses: ['needs_review', 'ready'],
      component: () => import('./action-items-tab.contribution'),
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
