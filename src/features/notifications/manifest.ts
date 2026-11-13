import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureManifest } from '@/lib/features/types';

export const manifest = {
  ...FEATURE_CATALOG.notifications,
  settingsSections: [
    {
      id: 'notifications.preferences',
      label: 'Notifications',
      order: 40,
      load: () => import('./notification-settings.contribution'),
    },
  ],
  assistantTools: () => import('./assistant'),
} satisfies FeatureManifest;
