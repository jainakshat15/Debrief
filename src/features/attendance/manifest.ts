import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.attendance,
  nav: {
    student: [
      {
        id: 'attendance.my-attendance',
        label: 'Attendance',
        href: '/learn/attendance',
        icon: 'UserCheck',
        order: 45,
      },
    ],
  },
  classTabs: [
    {
      id: 'attendance.attendance',
      label: 'Attendance',
      order: 30,
      audience: 'teacher',
      component: () => import('./attendance-tab.contribution'),
    },
    {
      id: 'attendance.my-attendance',
      label: 'My attendance',
      order: 30,
      audience: 'student',
      component: () => import('./attendance-tab.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
