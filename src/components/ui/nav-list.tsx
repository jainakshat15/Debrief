"use client";

import type { ComponentProps, ReactNode } from "react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";
import { Tooltip } from "./tooltip";
import { isNavItemActive, type NavGroup, type NavItem } from "./nav-types";

export type NavIconMap = Record<string, LucideIcon>;

export interface NavListProps extends Omit<ComponentProps<"nav">, "children"> {
  groups: NavGroup[];
  /** Current path; defaults to usePathname(). */
  pathname?: string | null;
  /** Icons only, labels in tooltips (collapsed sidebar). */
  collapsed?: boolean;
  /** Called after a link is followed (e.g. close the More sheet). */
  onNavigate?: () => void;
  /** Resolves string icon names (from feature manifests). */
  iconMap?: NavIconMap;
  /** `grid` lays items out two-up (phone More sheet). */
  layout?: "list" | "grid";
  /** Accessible name of the <nav>. */
  label?: string;
}

/** The href of the item that should be marked current: the longest matching href wins. */
export function findActiveHref(groups: NavGroup[], pathname: string | null): string | null {
  let best: string | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if (isNavItemActive(item, pathname) && (best === null || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}

function renderIcon(icon: NavItem["icon"], iconMap?: NavIconMap): ReactNode {
  if (icon === undefined || icon === null) return null;
  if (typeof icon === "string") {
    const Icon = iconMap?.[icon];
    return Icon ? <Icon aria-hidden className="size-[18px]" /> : null;
  }
  return icon;
}

export interface NavListItemProps {
  item: NavItem;
  active: boolean;
  collapsed?: boolean;
  iconMap?: NavIconMap;
  onNavigate?: () => void;
  className?: string;
}

export function NavListItem({ item, active, collapsed = false, iconMap, onNavigate, className }: NavListItemProps) {
  const icon = renderIcon(item.icon, iconMap);
  const hasBadge = item.badge !== undefined && item.badge !== "" && item.badge !== 0;
  // Collapsed: only attention badges (danger/accent) show, as a dot; the count stays in the accessible name.
  const showBadge = hasBadge && (!collapsed || (item.badgeTone ?? "neutral") !== "neutral");
  const badge =
    showBadge ? (
      <span
        className={cn(
          "ml-auto shrink-0 text-caption font-semibold tabular",
          item.badgeTone === "danger" && "rounded-full bg-danger px-1.5 text-danger-contrast",
          item.badgeTone === "accent" && "rounded-full bg-accent-soft px-1.5 text-accent-ink",
          // On the active item's tinted background the muted ink is below 4.5:1, so the count takes the active ink.
          (item.badgeTone ?? "neutral") === "neutral" && (active ? "text-accent-ink" : "text-ink-3"),
          collapsed && "absolute right-1 top-1 ml-0 size-2 overflow-hidden rounded-full bg-danger p-0 text-[0] text-transparent",
        )}
      >
        {item.badge}
      </span>
    ) : null;

  const link = (
    <NextLink
      href={item.href}
      data-slot="nav-list-item"
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? (item.badge !== undefined ? `${item.label} (${item.badge})` : item.label) : undefined}
      target={item.external ? "_blank" : undefined}
      rel={item.external ? "noopener noreferrer" : undefined}
      onClick={onNavigate}
      className={cn(
        "relative flex min-h-9 items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[0.9rem] font-medium text-ink-2 transition-colors duration-(--motion-fast)",
        "hover:bg-surface-2 hover:text-ink focus-visible:focus-ring max-md:min-h-11",
        "[&_svg]:shrink-0",
        active && "bg-accent-soft text-accent-ink hover:bg-accent-soft hover:text-accent-ink",
        collapsed && "size-10 justify-center px-0",
        className,
      )}
    >
      {icon}
      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {badge}
    </NextLink>
  );

  return collapsed ? (
    <Tooltip content={item.label} side="right">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

/** Sidebar / sheet navigation. Marks the current page with aria-current="page". */
export function NavList({
  groups,
  pathname: pathnameProp,
  collapsed = false,
  onNavigate,
  iconMap,
  layout = "list",
  label = "Main",
  className,
  ...props
}: NavListProps) {
  const routerPath = usePathname();
  const pathname = pathnameProp === undefined ? routerPath : pathnameProp;
  const activeHref = findActiveHref(groups, pathname);

  return (
    <nav data-slot="nav-list" aria-label={label} className={cn("grid gap-4", className)} {...props}>
      {groups.map((group, gi) => {
        const headingId = group.label ? `nav-${group.id ?? gi}-${label.replace(/\s+/g, "-").toLowerCase()}` : undefined;
        return (
          <div key={group.id ?? gi} className="grid gap-1">
            {group.label && !collapsed && (
              <p id={headingId} className="eyebrow px-2.5 pb-0.5">
                {group.label}
              </p>
            )}
            {group.label && collapsed && gi > 0 && <hr className="mx-2 border-line" />}
            <ul
              aria-labelledby={!collapsed ? headingId : undefined}
              className={cn(layout === "grid" ? "grid grid-cols-2 gap-1" : "grid gap-0.5", collapsed && "justify-items-center")}
            >
              {group.items.map((item) => (
                <li key={item.id ?? item.href} className="min-w-0">
                  <NavListItem
                    item={item}
                    active={item.href === activeHref}
                    collapsed={collapsed}
                    iconMap={iconMap}
                    onNavigate={onNavigate}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
