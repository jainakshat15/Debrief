import type { ReactNode } from "react";

/**
 * Navigation data shared by NavList and the app shells. Plain, serialisable data so Server Components
 * (feature manifests) can build it. `icon` is a ReactNode (e.g. `<Users />`) or a PascalCase lucide name from NAV_ICONS
 * (see src/components/shell/nav-icons.ts) so manifests can stay JSX-free.
 */
export interface NavItem {
  /** Stable key; defaults to href. */
  id?: string;
  label: string;
  href: string;
  icon?: ReactNode | string;
  /** Count or short text shown at the end of the row (e.g. unread messages). */
  badge?: number | string;
  /** Make the badge stand out (e.g. needs attention). */
  badgeTone?: "neutral" | "accent" | "danger";
  /** `prefix` (default) marks the item active on nested routes; `exact` only on the exact path. */
  match?: "prefix" | "exact";
  external?: boolean;
  /** Other paths that belong to this item (e.g. its settings page). */
  also?: readonly string[];
}

export interface NavGroup {
  id?: string;
  /** Optional group heading (shown as an eyebrow). */
  label?: string;
  items: NavItem[];
}

/** True when `pathname` should mark `item` as the current page. */
export function isNavItemActive(item: Pick<NavItem, "href" | "match" | "external" | "also">, pathname: string | null): boolean {
  if (!pathname || item.external) return false;
  if (item.also?.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return true;
  const href = item.href.split(/[?#]/)[0] ?? item.href;
  if (item.match === "exact" || href === "/") return pathname === href;
  return pathname === href || pathname.startsWith(href.endsWith("/") ? href : `${href}/`);
}
