import type { ReactNode } from "react";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";

export interface DescriptionItem {
  id?: string;
  term: ReactNode;
  description: ReactNode;
  /** InfoTip text next to the term. */
  info?: ReactNode;
}

export interface DescriptionListProps {
  items: DescriptionItem[];
  /** 1: term beside value. 2: two columns of stacked pairs (one column on phones). */
  columns?: 1 | 2;
  className?: string;
}

/** Term/value pairs (class details, profile facts). */
export function DescriptionList({ items, columns = 1, className }: DescriptionListProps) {
  return (
    <dl
      data-slot="description-list"
      className={cn(
        "grid min-w-0 gap-x-6 text-body",
        columns === 2 ? "grid-cols-2 gap-y-4 max-sm:grid-cols-1" : "grid-cols-[minmax(110px,max-content)_minmax(0,1fr)] gap-y-2.5 max-sm:grid-cols-1 max-sm:gap-y-0",
        className,
      )}
    >
      {items.map((item, idx) => (
        <div
          key={item.id ?? idx}
          className={cn("min-w-0", columns === 2 ? "grid gap-0.5" : "contents max-sm:mb-2.5 max-sm:grid max-sm:gap-0.5")}
        >
          <dt className="flex items-center gap-1 text-small font-semibold text-ink-3">
            {item.term}
            {item.info && <InfoTip label={typeof item.term === "string" ? `About ${item.term}` : undefined}>{item.info}</InfoTip>}
          </dt>
          <dd className="m-0 min-w-0 break-words text-ink">{item.description}</dd>
        </div>
      ))}
    </dl>
  );
}
