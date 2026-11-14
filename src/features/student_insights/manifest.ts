import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.student_insights,
  nav: {
    teacher: [
      {
        id: 'student_insights.students',
        label: 'Students',
        href: '/teach/students',
        icon: 'Users',
        order: 70,
        group: 'People',
      },
    ],
  },
  dashboardWidgets: [
    {
      id: 'student_insights.falling-behind',
      kind: 'counter',
      order: 40,
      load: () => import('./students-falling-behind.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
