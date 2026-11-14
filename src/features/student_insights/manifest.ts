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
        order: 60,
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
    {
      id: 'student_insights.falling-behind-list',
      kind: 'panel',
      order: 70,
      load: () => import('./falling-behind-list.contribution'),
    },
  ],
  settingsSections: [
    {
      id: 'student_insights.thresholds',
      label: 'Students falling behind',
      order: 60,
      load: () => import('./thresholds-settings.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
