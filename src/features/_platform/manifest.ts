import type { CoreModuleManifest } from '@/lib/features/types';

/**
 * Institute nav hrefs contain an `{orgSlug}` placeholder; the institute shell replaces it with the
 * current institute's slug before rendering.
 */
export const manifest = {
  key: '_platform',
  name: 'Platform',
  description: 'Core screens that are always on: profile, onboarding, batches, invites and institutes.',
  nav: {
    teacher: [
      {
        id: '_platform.batches',
        label: 'Batches',
        href: '/teach/batches',
        icon: 'UsersRound',
        order: 65,
        group: 'People',
      },
      {
        id: '_platform.settings',
        label: 'Settings',
        href: '/teach/settings',
        icon: 'Settings',
        order: 900,
      },
    ],
    student: [
      {
        id: '_platform.settings',
        label: 'Settings',
        href: '/learn/settings',
        icon: 'Settings',
        order: 900,
      },
    ],
    institute: [
      {
        id: '_platform.institute-overview',
        label: 'Overview',
        href: '/institute/{orgSlug}',
        icon: 'LayoutDashboard',
        order: 0,
        match: 'exact',
      },
      {
        id: '_platform.institute-teachers',
        label: 'Teachers',
        href: '/institute/{orgSlug}/teachers',
        icon: 'Users',
        order: 10,
      },
      {
        id: '_platform.institute-students',
        label: 'Students',
        href: '/institute/{orgSlug}/students',
        icon: 'GraduationCap',
        order: 15,
      },
      {
        id: '_platform.institute-features',
        label: 'Features',
        href: '/institute/{orgSlug}/features',
        icon: 'ToggleLeft',
        order: 20,
      },
      {
        id: '_platform.institute-settings',
        label: 'Settings',
        href: '/institute/{orgSlug}/settings',
        icon: 'Settings',
        order: 900,
      },
    ],
  },
  settingsSections: [
    {
      id: '_platform.profile',
      label: 'Profile',
      order: 10,
      load: () => import('./profile-settings.contribution'),
    },
    {
      id: '_platform.features',
      label: 'Features',
      order: 20,
      load: () => import('./features-billing-settings.contribution'),
    },
    {
      id: '_platform.ai',
      label: 'AI',
      order: 30,
      load: () => import('./ai-settings.contribution'),
    },
    {
      id: '_platform.context',
      label: 'AI context',
      needsAi: true,
      order: 35,
      load: () => import('./ai-context-settings.contribution'),
    },
    {
      id: '_platform.app',
      label: 'Desktop app',
      order: 45,
      load: () => import('./desktop-app-settings.contribution'),
    },
    {
      id: '_platform.workspaces',
      label: 'Workspaces',
      order: 50,
      load: () => import('./workspaces-settings.contribution'),
    },
    {
      id: '_platform.account',
      label: 'Account',
      order: 900,
      load: () => import('./account-settings.contribution'),
    },
  ],
  fileAccess: () => import('./file-access'),
  assistantTools: () => import('./assistant'),
} satisfies CoreModuleManifest;
