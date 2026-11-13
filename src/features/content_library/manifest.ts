import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.content_library,
  nav: {
    teacher: [
      {
        id: 'content_library.library',
        label: 'Library',
        href: '/teach/library',
        icon: 'Library',
        order: 40,
        group: 'Content',
      },
    ],
    student: [
      {
        id: 'content_library.library',
        label: 'Library',
        href: '/learn/library',
        icon: 'Library',
        order: 40,
      },
    ],
  },
  studentHomeWidgets: [
    {
      id: 'content_library.new-for-you',
      order: 30,
      load: () => import('./new-for-you.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
