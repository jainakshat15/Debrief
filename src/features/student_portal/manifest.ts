import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.student_portal,
  nav: {
    student: [
      {
        id: 'student_portal.home',
        label: 'Home',
        href: '/learn',
        icon: 'Home',
        order: 0,
        match: 'exact',
      },
    ],
  },
} satisfies FeatureManifest;
