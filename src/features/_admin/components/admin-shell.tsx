import 'server-only';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell';
import type { NavGroup } from '@/components/shell';
import { getNav } from '@/features/registry';
import { requireAdminPage } from '../server/guard';
import { adminSignOutAction } from '../shell-actions';

const NO_FEATURES = new Set<never>();

/** Admin navigation grouped by the manifest's `group` (Platform, Insights, People, Operations). */
export function adminNav(): NavGroup[] {
  const groups = new Map<string, NavGroup>();
  for (const item of getNav('admin', NO_FEATURES)) {
    const label = item.group ?? 'Admin';
    const g = groups.get(label) ?? { id: label.toLowerCase(), label, items: [] };
    g.items.push({ id: item.id, label: item.label, href: item.href, icon: item.icon, match: item.match });
    groups.set(label, g);
  }
  return [...groups.values()];
}

/** The admin AppShell (resolves the viewer; signed-out → sign-in, non-admin → 404). */
export async function AdminShell({ children }: { children: ReactNode }) {
  const ctx = await requireAdminPage();
  return (
    <AppShell
      variant="admin"
      nav={adminNav()}
      user={{ name: ctx.viewer.name, email: ctx.viewer.email, avatarUrl: ctx.viewer.image ?? undefined }}
      onSignOut={adminSignOutAction.bind(null, undefined)}
      homeHref="/admin"
    >
      {children}
    </AppShell>
  );
}
