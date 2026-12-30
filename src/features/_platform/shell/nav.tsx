import type { NavGroup, NavItem as ShellNavItem } from '@/components/shell';
import type { NavItem } from '@/lib/features/types';

/**
 * Manifest nav (already sorted by `order`) → shell nav groups. Manifest icon names (PascalCase lucide names) pass
 * straight through; the shell resolves them with NAV_ICONS. Consecutive items with the same `group` share a
 * labelled group; items without a group form unlabelled groups, so the sidebar keeps the manifests' order.
 */
export function toShellNav(items: readonly NavItem[], replace: Record<string, string> = {}): NavGroup[] {
  const out: NavGroup[] = [];
  for (const item of items) {
    let href = item.href;
    for (const [k, v] of Object.entries(replace)) href = href.replaceAll(k, v);
    const navItem: ShellNavItem = {
      id: item.id,
      label: item.label,
      href,
      icon: item.icon,
      ...(item.match ? { match: item.match } : {}),
      ...(item.also ? { also: item.also } : {}),
    };
    const label = item.group;
    const last = out.at(-1);
    if (last && last.label === label) last.items.push(navItem);
    else out.push({ id: `${label ?? 'main'}-${out.length}`, ...(label ? { label } : {}), items: [navItem] });
  }
  return out;
}
