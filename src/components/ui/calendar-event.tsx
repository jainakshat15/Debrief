import type { CSSProperties, ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "./cn";
import { TONE_CLASSES, formatTime, type CalendarEvent } from "./calendar-utils";

export function eventAccessibleName(event: CalendarEvent, locale?: string): string {
  const time = `${formatTime(event.start, locale)} to ${formatTime(event.end, locale)}`;
  return [event.title, time, event.subtitle, event.status].filter(Boolean).join(", ");
}

export interface CalendarEventChipProps {
  event: CalendarEvent;
  onClick?: (event: CalendarEvent) => void;
  /** `compact`: one line (month grid); `block`: wraps (week grid). */
  layout?: "compact" | "block";
  showTime?: boolean;
  locale?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/** An event in a calendar: soft background with a coloured start bar; link or button when actionable. */
export function CalendarEventChip({ event, onClick, layout = "compact", showTime = true, locale, className, style, children }: CalendarEventChipProps) {
  const tone = TONE_CLASSES[event.tone ?? "accent"];
  const classes = cn(
    "flex min-w-0 rounded-[5px] border border-transparent border-l-[3px] px-1.5 py-0.5 text-left text-caption font-semibold text-ink",
    tone.bar,
    tone.soft,
    layout === "compact" ? "w-full items-center gap-1.5" : "flex-col items-start gap-0 overflow-hidden",
    (onClick || event.href) && "hover:brightness-[0.97] focus-visible:focus-ring",
    className,
  );
  const content = children ?? (
    <>
      {showTime && <span className="shrink-0 font-mono text-[0.6875rem] font-medium text-ink-2 tabular">{formatTime(event.start, locale)}</span>}
      <span className={cn("min-w-0", layout === "compact" ? "truncate" : "line-clamp-3")}>{event.title}</span>
      {layout === "block" && event.subtitle && <span className="min-w-0 truncate font-medium text-ink-2">{event.subtitle}</span>}
      {event.status && <span className="sr-only">, {event.status}</span>}
    </>
  );
  const label = eventAccessibleName(event, locale);

  if (event.href) {
    return (
      <NextLink data-slot="calendar-event" href={event.href} aria-label={label} title={label} className={cn(classes, "no-underline")} style={style}>
        {content}
      </NextLink>
    );
  }
  if (onClick) {
    return (
      <button data-slot="calendar-event" type="button" aria-label={label} title={label} className={classes} style={style} onClick={() => onClick(event)}>
        {content}
      </button>
    );
  }
  return (
    <div data-slot="calendar-event" aria-label={label} role="group" title={label} className={classes} style={style}>
      {content}
    </div>
  );
}
