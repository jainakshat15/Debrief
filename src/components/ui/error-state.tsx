"use client";

import type { ReactNode } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";

export interface ErrorStateProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Shows a retry button. */
  onRetry?: () => void;
  retryLabel?: string;
  /** Retry in progress. */
  retrying?: boolean;
  action?: ReactNode;
  /** Error code or request id, shown small for support. */
  code?: ReactNode;
  icon?: ReactNode;
  size?: "compact" | "default";
  titleAs?: "h1" | "h2" | "h3" | "p";
  className?: string;
}

/** Shown when something failed to load. Says what happened and how to recover. */
export function ErrorState({
  title = "Something went wrong",
  description = "We couldn't load this. Try again in a moment.",
  onRetry,
  retryLabel = "Try again",
  retrying = false,
  action,
  code,
  icon,
  size = "default",
  titleAs: Title = "h2",
  className,
}: ErrorStateProps) {
  const compact = size === "compact";
  return (
    <div
      data-slot="error-state"
      role="alert"
      className={cn(
        "mx-auto grid w-full max-w-md justify-items-center text-center",
        compact ? "gap-2 px-3 py-6" : "gap-3 px-4 py-12 max-sm:py-8",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid place-items-center rounded-full bg-danger-soft text-danger",
          compact ? "size-10 [&_svg]:size-5" : "size-14 [&_svg]:size-6",
        )}
      >
        {icon ?? <TriangleAlert />}
      </span>
      <div className="grid gap-1">
        <Title className={cn("font-display text-ink", compact ? "text-h4" : "text-h3")}>{title}</Title>
        {description && <p className="text-small text-pretty text-ink-2">{description}</p>}
      </div>
      {(onRetry || action) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button variant="primary" onClick={onRetry} loading={retrying} iconLeft={<RotateCw aria-hidden />}>
              {retryLabel}
            </Button>
          )}
          {action}
        </div>
      )}
      {code && <p className="font-mono text-caption text-ink-3">Reference: {code}</p>}
    </div>
  );
}
