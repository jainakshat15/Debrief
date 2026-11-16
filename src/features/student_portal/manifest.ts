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
  /**
   * Built-in blocks of the student home. Each block re-checks its owning feature per teacher (student side + portal)
   * and returns null when no teacher has it on. See docs/features/student_portal.md for the widget contract.
   * One block per concept: "Your classes" is scheduling's (`scheduling.upcoming-classes`, order 11); work from
   * assignments and quizzes is only here, in "Due next".
   */
  studentHomeWidgets: [
    {
      id: 'student_portal.overview',
      order: 0,
      column: 'full',
      load: () => import('./components/overview.contribution'),
    },
    { id: 'student_portal.due-next', order: 10, load: () => import('./components/due-next.contribution') },
    {
      id: 'student_portal.latest-summaries',
      order: 30,
      load: () => import('./components/latest-summaries.contribution'),
    },
    {
      id: 'student_portal.your-batches',
      order: 90,
      column: 'full',
      load: () => import('./components/your-batches.contribution'),
    },
  ],
} satisfies FeatureManifest;
