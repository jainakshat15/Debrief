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
        id: 'content_library.content',
        label: 'Content',
        href: '/learn/content',
        icon: 'Library',
        order: 40,
      },
    ],
  },
  classTabs: [
    {
      id: 'content_library.class-content',
      label: 'Content',
      order: 40,
      audience: 'teacher',
      component: () => import('./components/class-content-tab'),
    },
    {
      id: 'content_library.class-content-student',
      label: 'Content',
      order: 40,
      audience: 'student',
      component: () => import('./components/class-content-tab-student'),
    },
  ],
  studentHomeWidgets: [
    {
      id: 'content_library.new-for-you',
      order: 30,
      load: () => import('./new-for-you.contribution'),
    },
  ],
  fileAccess: () => import('./file-access'),
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
