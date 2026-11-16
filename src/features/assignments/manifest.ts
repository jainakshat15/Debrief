import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.assignments,
  nav: {
    teacher: [
      {
        id: 'assignments.list',
        label: 'Assignments',
        href: '/teach/assignments',
        icon: 'FileText',
        order: 50,
        group: 'Work',
      },
    ],
    student: [
      {
        id: 'assignments.list',
        label: 'Assignments',
        href: '/learn/assignments',
        icon: 'FileText',
        order: 50,
      },
      {
        id: 'assignments.marks',
        label: 'My marks',
        href: '/learn/marks',
        icon: 'Award',
        order: 55,
      },
    ],
  },
  classTabs: [
    {
      id: 'assignments.submissions',
      label: 'Submissions',
      order: 45,
      audience: 'teacher',
      component: () => import('./class-tab-teacher.contribution'),
    },
    {
      id: 'assignments.assignments-student',
      label: 'Assignments',
      order: 45,
      audience: 'student',
      component: () => import('./class-tab-student.contribution'),
    },
  ],
  dashboardWidgets: [
    {
      id: 'assignments.work-to-grade',
      kind: 'counter',
      order: 10,
      load: () => import('./work-to-grade.contribution'),
    },
    {
      id: 'assignments.grading-queue',
      kind: 'panel',
      order: 30,
      load: () => import('./grading-queue.contribution'),
    },
  ],
  calendarEvents: [
    {
      id: 'assignments.deadlines',
      order: 50,
      load: () => import('./calendar-events.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
  fileAccess: () => import('./file-access'),
} satisfies FeatureManifest;
