import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.recording,
  nav: {
    teacher: [
      {
        id: 'recording.recordings',
        label: 'Recordings',
        href: '/teach/recordings',
        also: ['/teach/recorder'],
        icon: 'Video',
        order: 22,
        group: 'Teach',
      },
    ],
  },
  classTabs: [
    {
      id: 'recording.recording',
      label: 'Recording',
      order: 55,
      audience: 'teacher',
      component: () => import('./recording-tab.contribution'),
    },
    {
      id: 'recording.recording-student',
      label: 'Recording',
      order: 55,
      audience: 'student',
      component: () => import('./recording-tab.contribution'),
    },
  ],
  settingsSections: [
    {
      id: 'recording.transcripts',
      label: 'Transcripts',
      order: 32,
      load: () => import('./transcript-settings.contribution'),
    },
  ],
  classesHeaderActions: [
    { id: 'recording.new-recorded-class', order: 10, load: () => import('./new-class.contribution') },
  ],
  assistantTools: () => import('./assistant'),
  fileAccess: () => import('./file-access'),
} satisfies FeatureManifest;
