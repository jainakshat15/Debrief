import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.quizzes,
  nav: {
    teacher: [
      {
        id: 'quizzes.quizzes',
        label: 'Quizzes',
        href: '/teach/quizzes',
        icon: 'ListChecks',
        order: 41,
        group: 'Content',
      },
    ],
    student: [
      {
        id: 'quizzes.quizzes',
        label: 'Quizzes',
        href: '/learn/quizzes',
        icon: 'ListChecks',
        order: 41,
      },
    ],
  },
  studentHomeWidgets: [
    {
      id: 'quizzes.quizzes-to-take',
      order: 40,
      load: () => import('./quizzes-to-take.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
