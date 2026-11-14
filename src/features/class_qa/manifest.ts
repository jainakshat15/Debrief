import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.class_qa,
  nav: {
    teacher: [
      {
        id: 'class_qa.questions',
        label: 'Questions',
        href: '/teach/questions',
        icon: 'MessageSquare',
        order: 55,
      },
    ],
    student: [
      {
        id: 'class_qa.my-questions',
        label: 'Questions',
        href: '/learn/questions',
        icon: 'MessageSquare',
        order: 50,
      },
    ],
  },
  classTabs: [
    {
      id: 'class_qa.questions',
      label: 'Questions',
      order: 30,
      audience: 'teacher',
      component: () => import('./questions-tab.contribution'),
    },
    {
      id: 'class_qa.questions-student',
      label: 'Questions',
      order: 30,
      audience: 'student',
      component: () => import('./questions-tab.contribution'),
    },
  ],
  dashboardWidgets: [
    {
      id: 'class_qa.open-questions',
      kind: 'panel',
      order: 60,
      load: () => import('./open-questions.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
