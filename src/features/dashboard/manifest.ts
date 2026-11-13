import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.dashboard,
  nav: {
    teacher: [
      {
        id: 'dashboard.home',
        label: 'Home',
        href: '/teach',
        icon: 'LayoutDashboard',
        order: 0,
        match: 'exact',
      },
    ],
  },
  dashboardWidgets: [
    {
      id: 'dashboard.today',
      kind: 'panel',
      order: 100,
      load: () => import('./today.contribution'),
    },
    {
      id: 'dashboard.next-7-days',
      kind: 'panel',
      order: 110,
      load: () => import('./next-7-days.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
