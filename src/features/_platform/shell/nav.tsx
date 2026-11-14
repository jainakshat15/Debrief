import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  Home,
  IndianRupee,
  LayoutDashboard,
  Layers,
  Library,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Mic,
  Palette,
  ScrollText,
  Settings,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trophy,
  User,
  UserCheck,
  Users,
  UsersRound,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { NavGroup, NavItem as ShellNavItem } from '@/components/shell';
import type { NavItem } from '@/lib/features/types';

/**
 * Manifest nav items use lucide icon names in PascalCase ("CalendarDays"). The shell's NAV_ICONS uses its own
 * lowercase names, so the shells resolve manifest names here and pass rendered icons.
 */
const ICONS: Record<string, LucideIcon> = {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  Home,
  IndianRupee,
  LayoutDashboard,
  Layers,
  Library,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Mic,
  Palette,
  ScrollText,
  Settings,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trophy,
  User,
  UserCheck,
  Users,
  UsersRound,
  Video,
};

export function navIcon(name: string) {
  const Icon = ICONS[name];
  return Icon ? <Icon aria-hidden strokeWidth={1.8} /> : name.toLowerCase();
}

/**
 * Manifest nav (already sorted by `order`) → shell nav groups. Consecutive items with the same `group` share a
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
      icon: navIcon(item.icon),
      ...(item.match ? { match: item.match } : {}),
    };
    const label = item.group;
    const last = out.at(-1);
    if (last && last.label === label) last.items.push(navItem);
    else out.push({ id: `${label ?? 'main'}-${out.length}`, ...(label ? { label } : {}), items: [navItem] });
  }
  return out;
}
