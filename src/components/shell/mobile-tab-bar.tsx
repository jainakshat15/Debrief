"use client";

import NextLink from "next/link";
import { Ellipsis } from "lucide-react";
import { cn } from "../ui/cn";
import type { NavItem } from "../ui/nav-types";
import { formatCount } from "./notification-bell";
import { NavIcon } from "./nav-icon";

export interface MobileTabBarProps {
  items: NavItem[];
  activeKey: string | null;
  moreActive: boolean;
  moreOpen: boolean;
  moreBadge?: number;
  onMore: () => void;
}

export function navKey(item: NavItem): string {
  return item.id ?? item.href;
}

const tabClass =
  "relative flex h-(--tabbar-h) min-w-0 flex-col items-center justify-center gap-[3px] px-0.5 text-[0.7rem] font-semibold text-ink-3 transition-colors focus-visible:focus-ring-inset";

function TabBadge({ value }: { value: number | string }) {
  const text = typeof value === "number" ? formatCount(value, 9) : value;
  return (
    <i
      aria-hidden
      className="absolute top-1.5 left-[calc(50%+5px)] h-[17px] min-w-[17px] rounded-full bg-danger px-1 text-center text-[0.64rem] leading-[17px] font-bold not-italic text-danger-contrast shadow-[0_0_0_2px_var(--surface)]"
    >
      {text}
    </i>
  );
}

function ActiveBar() {
  return <span aria-hidden className="absolute inset-x-[28%] top-0 h-[3px] rounded-b-[3px] bg-accent" />;
}

/** Phone/tablet bottom navigation: the first four pages plus "More". */
export function MobileTabBar({ items, activeKey, moreActive, moreOpen, moreBadge, onMore }: MobileTabBarProps) {
  return (
    <nav
      aria-label="Tabs"
      data-slot="mobile-tab-bar"
      className={cn(
        "fixed inset-x-0 bottom-0 z-(--z-tabbar) grid auto-cols-fr grid-flow-col border-t border-line bg-surface shadow-[0_-6px_20px_rgb(0_0_0/0.06)] md:hidden",
        "pr-[max(4px,env(safe-area-inset-right,0px))] pb-safe pl-[max(4px,env(safe-area-inset-left,0px))]",
        "sm:px-[max(8px,calc((100%-620px)/2))]",
      )}
    >
      {items.map((item) => {
        const active = navKey(item) === activeKey;
        const showBadge = item.badge !== undefined && item.badge !== 0 && item.badge !== "";
        return (
          <NextLink
            key={navKey(item)}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(tabClass, active && "text-accent-ink")}
          >
            {active && <ActiveBar />}
            <NavIcon icon={item.icon} className="size-[22px] [&_svg]:size-[22px]" />
            <span className="max-w-full truncate">{item.label}</span>
            {showBadge && item.badge !== undefined && <TabBadge value={item.badge} />}
            {showBadge && <span className="sr-only">({item.badge})</span>}
          </NextLink>
        );
      })}
      <button
        type="button"
        onClick={onMore}
        aria-haspopup="dialog"
        aria-expanded={moreOpen}
        className={cn(tabClass, (moreActive || moreOpen) && "text-accent-ink")}
      >
        {moreActive && <ActiveBar />}
        <Ellipsis aria-hidden className="size-[22px]" />
        <span>More</span>
        {moreBadge ? <TabBadge value={moreBadge} /> : null}
      </button>
    </nav>
  );
}
