import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.assignments,
  nav: {
    teacher: [
      {
        id: 'assignments.work',
        label: 'Work to grade',
        href: '/teach/work',
        icon: 'ClipboardCheck',
        order: 50,
        group: 'Work',
      },
    ],
    student: [
      {
        id: 'assignments.work',
        label: 'Work',
        href: '/learn/work',
        icon: 'ClipboardCheck',
        order: 50,
      },
    ],
  },
  dashboardWidgets: [
    {
      id: 'assignments.work-to-grade',
      kind: 'counter',
      order: 10,
      load: () => import('./work-to-grade.contribution'),
    },
  ],
  studentHomeWidgets: [
    {
      id: 'assignments.work-due',
      order: 20,
      load: () => import('./work-due.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
