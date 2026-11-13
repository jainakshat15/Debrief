"use client";

import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "./cn";
import { useIsHandheld } from "./use-media-query";

export interface SplitViewProps {
  /** The list pane (conversations, students, library items). */
  list: ReactNode;
  /** The detail pane for the selected item. */
  detail: ReactNode;
  /** Whether an item is selected. On handheld screens this decides which pane shows. */
  hasSelection: boolean;
  /** Called by the back button on handheld screens (clear the selection). */
  onBack?: () => void;
  backLabel?: string;
  /** Accessible names for the panes. */
  listLabel?: string;
  detailLabel?: string;
  /** List pane width on desktop (CSS length, default 340px). */
  listWidth?: string;
  /** Shown in the detail pane on desktop when nothing is selected. */
  emptyDetail?: ReactNode;
  className?: string;
}

/**
 * List/detail layout. Desktop: two panes side by side. Handheld (≤ 900px): one pane at a time —
 * the list, or the detail with a back button.
 */
export function SplitView({
  list,
  detail,
  hasSelection,
  onBack,
  backLabel = "Back",
  listLabel = "List",
  detailLabel = "Details",
  listWidth = "340px",
  emptyDetail,
  className,
}: SplitViewProps) {
  const handheld = useIsHandheld();
  const showList = !handheld || !hasSelection;
  const showDetail = !handheld || hasSelection;

  return (
    <div
      data-slot="split-view"
      data-pane={handheld ? (hasSelection ? "detail" : "list") : "both"}
      className={cn(
        "grid min-h-0 min-w-0 overflow-hidden rounded-md border border-line bg-surface",
        "md:grid-cols-[var(--split-list)_minmax(0,1fr)]",
        className,
      )}
      style={{ "--split-list": listWidth } as CSSProperties}
    >
      {showList && (
        <section aria-label={listLabel} className="min-h-0 min-w-0 overflow-y-auto md:border-r md:border-line">
          {list}
        </section>
      )}
      {showDetail && (
        <section aria-label={detailLabel} className="flex min-h-0 min-w-0 flex-col">
          {handheld && onBack && (
            <div className="flex items-center border-b border-line px-2 py-1.5">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-sm px-2 text-small font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {backLabel}
              </button>
            </div>
          )}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">{hasSelection ? detail : (emptyDetail ?? detail)}</div>
        </section>
      )}
    </div>
  );
}
