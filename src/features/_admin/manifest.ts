import type { CoreModuleManifest } from '@/lib/features/types';

/** Icons are names from NAV_ICONS (src/components/shell/nav-icons.ts). */
export const manifest = {
  key: '_admin',
  name: 'Admin console',
  description: 'Platform admin console: features, pricing, AI models, tenants, usage and audit.',
  nav: {
    admin: [
      { id: '_admin.overview', label: 'Overview', href: '/admin', icon: 'dashboard', order: 0, match: 'exact', group: 'Platform' },
      { id: '_admin.features', label: 'Features', href: '/admin/features', icon: 'features', order: 10, group: 'Platform' },
      { id: '_admin.pricing', label: 'Pricing', href: '/admin/pricing', icon: 'billing', order: 20, group: 'Platform' },
      { id: '_admin.ai', label: 'AI models', href: '/admin/ai', icon: 'assistant', order: 30, group: 'Platform' },
      { id: '_admin.usage', label: 'Usage', href: '/admin/usage', icon: 'usage', order: 40, group: 'Insights' },
      { id: '_admin.institutes', label: 'Institutes', href: '/admin/institutes', icon: 'institutes', order: 50, group: 'People' },
      { id: '_admin.users', label: 'Users', href: '/admin/users', icon: 'students', order: 60, group: 'People' },
      { id: '_admin.jobs', label: 'Jobs and webhooks', href: '/admin/jobs', icon: 'bots', order: 70, group: 'Operations' },
      { id: '_admin.audit', label: 'Audit log', href: '/admin/audit', icon: 'reports', order: 80, group: 'Operations' },
    ],
  },
} satisfies CoreModuleManifest;
