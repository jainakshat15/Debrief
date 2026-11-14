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
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
