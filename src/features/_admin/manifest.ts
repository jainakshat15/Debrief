import type { CoreModuleManifest } from '@/lib/features/types';

export const manifest = {
  key: '_admin',
  name: 'Admin console',
  description: 'Platform admin console: features, pricing, AI models, tenants, usage and audit.',
  nav: {
    admin: [
      {
        id: '_admin.overview',
        label: 'Overview',
        href: '/admin',
        icon: 'LayoutDashboard',
        order: 0,
        match: 'exact',
      },
      {
        id: '_admin.features',
        label: 'Features',
        href: '/admin/features',
        icon: 'ToggleLeft',
        order: 10,
      },
      {
        id: '_admin.pricing',
        label: 'Pricing',
        href: '/admin/pricing',
        icon: 'IndianRupee',
        order: 20,
      },
      {
        id: '_admin.ai',
        label: 'AI models',
        href: '/admin/ai',
        icon: 'Sparkles',
        order: 30,
      },
      {
        id: '_admin.institutes',
        label: 'Institutes',
        href: '/admin/institutes',
        icon: 'Building2',
        order: 40,
      },
      {
        id: '_admin.teachers',
        label: 'Teachers',
        href: '/admin/teachers',
        icon: 'GraduationCap',
        order: 50,
      },
      {
        id: '_admin.students',
        label: 'Students',
        href: '/admin/students',
        icon: 'Users',
        order: 60,
      },
      {
        id: '_admin.usage',
        label: 'Usage',
        href: '/admin/usage',
        icon: 'BarChart3',
        order: 70,
      },
      {
        id: '_admin.audit',
        label: 'Audit log',
        href: '/admin/audit',
        icon: 'ScrollText',
        order: 80,
      },
    ],
  },
} satisfies CoreModuleManifest;
