import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.planner,
  nav: {
    teacher: [
      {
        id: 'planner.planner',
        label: 'Planner',
        href: '/teach/planner',
        icon: 'ClipboardList',
        order: 31,
        group: 'Teach',
      },
    ],
  },
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
