import type { ReactNode } from "react";
import { cn } from "./cn";
import type { Tone } from "./badge";

export interface TimelineItem {
  id: string;
  title: ReactNode;
  time?: ReactNode;
  /** ISO date for the <time> element. */
  dateTime?: string;
  description?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  /** Extra trailing content (a StatusBadge, a link). */
  status?: ReactNode;
}

const DOT: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-3 border-line",
  accent: "bg-accent-soft text-accent-ink border-transparent",
  success: "bg-success-soft text-success border-transparent",
  warning: "bg-warning-soft text-warning border-transparent",
  danger: "bg-danger-soft text-danger border-transparent",
  info: "bg-info-soft text-info border-transparent",
};

/** A vertical list of events in time order (class activity, submission history). */
export function Timeline({ items, className }: { items: TimelineItem[]; className?: string }) {
  return (
    <ol data-slot="timeline" className={cn("grid min-w-0", className)}>
      {items.map((item, idx) => {
        const last = idx === items.length - 1;
        return (
          <li key={item.id} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-3">
            {!last && <span aria-hidden className="absolute top-8 bottom-0 left-[13.5px] w-px bg-line" />}
            <span
              aria-hidden
              className={cn(
                "z-(--z-raised) mt-0.5 grid size-7 place-items-center rounded-full border [&_svg]:size-3.5",
                DOT[item.tone ?? "neutral"],
              )}
            >
              {item.icon ?? <span className="size-2 rounded-full bg-current" />}
            </span>
            <div className={cn("grid min-w-0 gap-0.5", !last && "pb-5")}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 font-semibold text-ink">{item.title}</span>
                {item.status}
              </div>
              {item.time && (
                <time dateTime={item.dateTime} className="text-small text-ink-3">
                  {item.time}
                </time>
              )}
              {item.description && <div className="text-small text-ink-2">{item.description}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
