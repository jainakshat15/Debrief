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
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
