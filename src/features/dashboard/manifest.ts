import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

/**
 * Panel placement on /teach (see docs/features/dashboard.md): order < 50 → main column, 50–99 → side column,
 * ≥ 100 → full width under "How your batches are doing". Counters render in the top row by order.
 */
export const manifest = {
  ...FEATURE_CATALOG.dashboard,
  nav: {
    teacher: [
      {
        id: 'dashboard.home',
        label: 'Dashboard',
        href: '/teach',
        icon: 'LayoutDashboard',
        order: 10,
        match: 'exact',
      },
    ],
  },
  dashboardWidgets: [
    { id: 'dashboard.today', kind: 'panel', order: 5, load: () => import('./today.contribution') },
    {
      id: 'dashboard.classes-to-review',
      kind: 'panel',
      order: 20,
      load: () => import('./classes-to-review.contribution'),
    },
    {
      id: 'dashboard.waiting-for-reply',
      kind: 'panel',
      order: 55,
      load: () => import('./waiting-for-reply.contribution'),
    },
    { id: 'dashboard.batches', kind: 'panel', order: 100, load: () => import('./batches.contribution') },
    {
      id: 'dashboard.class-by-class',
      kind: 'panel',
      order: 105,
      load: () => import('./class-by-class.contribution'),
    },
    { id: 'dashboard.weak-topics', kind: 'panel', order: 110, load: () => import('./weak-topics.contribution') },
    { id: 'dashboard.syllabus', kind: 'panel', order: 120, load: () => import('./syllabus.contribution') },
    { id: 'dashboard.usage', kind: 'panel', order: 130, load: () => import('./usage.contribution') },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
