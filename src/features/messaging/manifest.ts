import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.messaging,
  nav: {
    teacher: [
      {
        id: 'messaging.messages',
        label: 'Messages',
        href: '/teach/messages',
        icon: 'MessagesSquare',
        order: 60,
        group: 'Communicate',
      },
    ],
    student: [
      {
        id: 'messaging.messages',
        label: 'Messages',
        href: '/learn/messages',
        icon: 'MessagesSquare',
        order: 60,
      },
    ],
  },
  dashboardWidgets: [
    {
      id: 'messaging.waiting-for-reply',
      kind: 'counter',
      order: 30,
      load: () => import('./waiting-for-reply.contribution'),
    },
  ],
  studentHomeWidgets: [
    {
      id: 'messaging.unread-messages',
      column: 'side',
      order: 25,
      load: () => import('./unread-messages.contribution'),
    },
  ],
  fileAccess: () => import('./file-access'),
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
