import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.syllabus,
  nav: {
    teacher: [
      {
        id: 'syllabus.syllabus',
        label: 'Syllabus',
        href: '/teach/syllabus',
        icon: 'BookOpen',
        order: 30,
        group: 'Teach',
      },
    ],
  },
  classTabs: [
    {
      id: 'syllabus.topics',
      label: 'Topics',
      order: 60,
      audience: 'teacher',
      component: () => import('./topics-tab.contribution'),
    },
    {
      id: 'syllabus.topics-student',
      label: 'Topics',
      order: 60,
      audience: 'student',
      component: () => import('./topics-tab.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
