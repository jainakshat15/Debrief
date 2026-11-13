"use client";

import type { ReactNode } from "react";
import { Bell } from "lucide-react";
import { cn } from "../ui/cn";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

export interface NotificationBellProps {
  /** Unread count; 0 hides the badge. */
  count?: number;
  /** Counts above this show as "9+". */
  max?: number;
  /** Popover content (the notifications feature renders its list here). */
  children?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function formatCount(count: number, max: number): string {
  return count > max ? `${max}+` : String(count);
}

/** Bell button with an unread badge; opens a popover with whatever the notifications feature renders. */
export function NotificationBell({ count = 0, max = 9, children, open, onOpenChange, className }: NotificationBellProps) {
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        data-slot="notification-bell"
        aria-label={label}
        className={cn(
          "relative inline-grid size-(--control-h) shrink-0 place-items-center rounded-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink focus-visible:focus-ring",
          className,
        )}
      >
        <Bell aria-hidden className="size-[18px]" />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute top-1 right-0.5 min-w-[18px] rounded-full bg-danger px-1 text-center text-[0.65rem] leading-[18px] font-bold text-danger-contrast shadow-[0_0_0_2px_var(--surface)] tabular"
          >
            {formatCount(count, max)}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Notifications"
        className="w-[min(380px,calc(100vw-16px))] max-h-[min(560px,calc(100dvh-var(--topbar-h)-var(--mob-bottom)-24px))] overflow-y-auto p-0"
      >
        {children ?? <p className="p-4 text-small text-ink-3">You&apos;re all caught up.</p>}
      </PopoverContent>
    </Popover>
  );
}
