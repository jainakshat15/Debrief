import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.scheduling,
  nav: {
    teacher: [
      {
        id: 'scheduling.classes',
        label: 'Classes',
        href: '/teach/classes',
        icon: 'CalendarDays',
        order: 20,
        group: 'Teach',
      },
      {
        id: 'scheduling.calendar',
        label: 'Calendar',
        href: '/teach/calendar',
        icon: 'Calendar',
        order: 21,
        group: 'Teach',
      },
    ],
    student: [
      {
        id: 'scheduling.classes',
        label: 'Classes',
        href: '/learn/classes',
        icon: 'CalendarDays',
        order: 20,
      },
      {
        id: 'scheduling.calendar',
        label: 'Calendar',
        href: '/learn/calendar',
        icon: 'Calendar',
        order: 21,
      },
    ],
  },
  classTabs: [
    {
      id: 'scheduling.details',
      label: 'Details & invites',
      order: 5,
      audience: 'teacher',
      component: () => import('./details-tab.contribution'),
    },
    {
      id: 'scheduling.details-student',
      label: 'Overview',
      order: 5,
      audience: 'student',
      component: () => import('./details-tab.contribution'),
    },
  ],
  /** The student home's only "Your classes" block (next to student_portal's "Due next", order 10). */
  studentHomeWidgets: [
    {
      id: 'scheduling.upcoming-classes',
      column: 'side',
      order: 11,
      load: () => import('./upcoming-classes.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
