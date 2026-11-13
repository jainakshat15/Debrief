import type { ReactNode } from "react";
import { Inbox } from "lucide-react";
import { cn } from "./cn";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  /** Say what to do next ("Schedule your first class to see it here."). */
  description?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  size?: "compact" | "default";
  /** Heading level of the title (default h3). */
  titleAs?: "h2" | "h3" | "h4" | "p";
  className?: string;
}

/** What an empty list shows: what it is, and what to do next. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  size = "default",
  titleAs: Title = "h3",
  className,
}: EmptyStateProps) {
  const compact = size === "compact";
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "mx-auto grid w-full max-w-md justify-items-center text-center",
        compact ? "gap-2 px-3 py-6" : "gap-3 px-4 py-12 max-sm:py-8",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid place-items-center rounded-full bg-surface-2 text-ink-3",
          compact ? "size-10 [&_svg]:size-5" : "size-14 [&_svg]:size-6",
        )}
      >
        {icon ?? <Inbox />}
      </span>
      <div className="grid gap-1">
        <Title className={cn("font-display text-ink", compact ? "text-h4" : "text-h3")}>{title}</Title>
        {description && <p className="text-small text-pretty text-ink-2">{description}</p>}
      </div>
      {(action || secondaryAction) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
