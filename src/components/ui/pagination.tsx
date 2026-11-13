"use client";

import type { ComponentProps, ReactNode } from "react";
import NextLink from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "./cn";

export interface PaginationProps extends Omit<ComponentProps<"nav">, "children"> {
  /** 1-based current page. */
  page: number;
  pageCount: number;
  /** Button mode: called with the new page. */
  onPageChange?: (page: number) => void;
  /** Link mode (preferred for server-rendered lists): returns the URL for a page. */
  getHref?: (page: number) => string;
  /** Pages shown on each side of the current one (default 1). */
  siblingCount?: number;
  label?: string;
}

type Slot = number | "gap-start" | "gap-end";

/** Page numbers with gaps: 1 … 4 5 6 … 20. Exported for tests. */
export function paginationRange(page: number, pageCount: number, siblingCount = 1): Slot[] {
  const total = siblingCount * 2 + 5;
  if (pageCount <= total) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const left = Math.max(page - siblingCount, 1);
  const right = Math.min(page + siblingCount, pageCount);
  // A gap that would hide a single page shows that page instead.
  const leftGap = left > 3;
  const rightGap = right < pageCount - 2;
  const edge = siblingCount * 2 + 3; // keeps the width stable near the ends
  if (!leftGap) return [...range(1, edge), "gap-end", pageCount];
  if (!rightGap) return [1, "gap-start", ...range(pageCount - edge + 1, pageCount)];
  return [1, "gap-start", ...range(left, right), "gap-end", pageCount];
}

const itemClass =
  "inline-flex h-(--control-h) min-w-(--control-h) items-center justify-center gap-1 rounded-sm px-2 text-[0.875rem] font-semibold tabular transition-colors focus-visible:focus-ring";

export function Pagination({
  page,
  pageCount,
  onPageChange,
  getHref,
  siblingCount = 1,
  label = "Pagination",
  className,
  ...props
}: PaginationProps) {
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(1, page), pageCount);

  const control = (target: number, content: ReactNode, opts: { label?: string; active?: boolean; disabled?: boolean; className?: string }) => {
    const cls = cn(
      itemClass,
      opts.active ? "bg-accent text-accent-contrast" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
      opts.disabled && "pointer-events-none opacity-40",
      opts.className,
    );
    if (opts.disabled) {
      return (
        <span aria-disabled="true" className={cls}>
          {content}
        </span>
      );
    }
    if (getHref) {
      return (
        <NextLink href={getHref(target)} aria-label={opts.label} aria-current={opts.active ? "page" : undefined} className={cls}>
          {content}
        </NextLink>
      );
    }
    return (
      <button type="button" aria-label={opts.label} aria-current={opts.active ? "page" : undefined} className={cls} onClick={() => onPageChange?.(target)}>
        {content}
      </button>
    );
  };

  return (
    <nav data-slot="pagination" aria-label={label} className={cn("flex items-center justify-between gap-2 sm:justify-center", className)} {...props}>
      {control(current - 1, <><ChevronLeft aria-hidden className="size-4" /><span className="max-sm:sr-only sm:max-md:sr-only">Previous</span></>, {
        label: "Previous page",
        disabled: current <= 1,
        className: "md:pr-3",
      })}
      <ul className="flex items-center gap-1 max-sm:hidden">
        {paginationRange(current, pageCount, siblingCount).map((slot) => (
          <li key={slot}>
            {typeof slot === "number" ? (
              control(slot, slot, { label: `Page ${slot}`, active: slot === current })
            ) : (
              <span aria-hidden className="inline-flex h-(--control-h) w-6 items-center justify-center text-ink-3">
                …
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-small font-semibold text-ink-2 sm:hidden" aria-live="polite">
        Page {current} of {pageCount}
      </p>
      {control(current + 1, <><span className="max-sm:sr-only sm:max-md:sr-only">Next</span><ChevronRight aria-hidden className="size-4" /></>, {
        label: "Next page",
        disabled: current >= pageCount,
        className: "md:pl-3",
      })}
    </nav>
  );
}
