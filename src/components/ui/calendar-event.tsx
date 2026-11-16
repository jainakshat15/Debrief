"use client";

import type { CSSProperties, ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "./cn";
import { TONE_CLASSES, formatTime, type CalendarEvent, type CalendarEventVariant } from "./calendar-utils";
import { useViewerLocale } from "./viewer-locale";

export function eventAccessibleName(event: CalendarEvent, locale?: string): string {
  const time = event.due
    ? `due ${formatTime(event.start, locale)}`
    : `${formatTime(event.start, locale)} to ${formatTime(event.end, locale)}`;
  // "Planned" must reach screen readers even when the event has no status text (the dashed border is visual only).
  const planned = event.variant === "planned" && !event.status ? "Planned" : undefined;
  return [event.title, time, event.subtitle, event.status, planned].filter(Boolean).join(", ");
}

export interface CalendarEventChipProps {
  event: CalendarEvent;
  onClick?: (event: CalendarEvent) => void;
  /** `compact`: one line (month grid); `block`: wraps (week grid). */
  layout?: "compact" | "block";
  /**
   * `solid` (default): soft tone background with a coloured start bar. `planned`: dashed outline on the surface, for
   * things that aren't scheduled yet (planner rows, drafts). Defaults to `event.variant`.
   */
  variant?: CalendarEventVariant;
  showTime?: boolean;
  /** Defaults to the viewer's locale (ViewerLocaleProvider). */
  locale?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/** An event in a calendar: soft background with a coloured start bar (or dashed when planned); link or button when actionable. */
export function CalendarEventChip({
  event,
  onClick,
  layout = "compact",
  variant: variantProp,
  showTime = true,
  locale: localeProp,
  className,
  style,
  children,
}: CalendarEventChipProps) {
  const viewer = useViewerLocale();
  const locale = localeProp ?? viewer.locale;
  const variant = variantProp ?? event.variant ?? "solid";
  const tone = TONE_CLASSES[event.tone ?? "accent"];
  const classes = cn(
    "flex min-w-0 rounded-[5px] border-l-[3px] px-1.5 py-0.5 text-left text-caption font-semibold",
    variant === "planned"
      ? ["border border-dashed bg-surface text-ink-2", tone.bar]
      : event.due
        ? ["border bg-surface text-ink", tone.bar]
        : ["border border-transparent text-ink", tone.bar, tone.soft],
    layout === "compact" ? "w-full items-center gap-1.5" : "flex-col items-start gap-0 overflow-hidden",
    (onClick || event.href) && "hover:brightness-[0.97] focus-visible:focus-ring",
    className,
  );
  const content = children ?? (
    <>
      {showTime && !event.due && <span className="shrink-0 font-mono text-[0.6875rem] font-medium text-ink-2 tabular">{formatTime(event.start, locale)}</span>}
      <span className={cn("min-w-0", layout === "compact" ? "truncate" : "line-clamp-3")}>
        {event.due && <span className="font-medium text-ink-2">Due: </span>}
        {event.title}
      </span>
      {layout === "block" && event.subtitle && <span className="min-w-0 truncate font-medium text-ink-2">{event.subtitle}</span>}
      {event.status && <span className="sr-only">, {event.status}</span>}
    </>
  );
  const label = eventAccessibleName({ ...event, variant }, locale);
  // Links and buttons take their name from their content (no aria-label), so the name always contains the visible
  // text (WCAG 2.5.3): the full description is read once, the shortened visible chip is hidden from screen readers.
  const named = (
    <>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="contents">
        {content}
      </span>
    </>
  );

  if (event.href) {
    return (
      <NextLink data-slot="calendar-event" data-variant={variant} href={event.href} title={label} className={cn(classes, "no-underline")} style={style}>
        {named}
      </NextLink>
    );
  }
  if (onClick) {
    return (
      <button data-slot="calendar-event" data-variant={variant} type="button" title={label} className={classes} style={style} onClick={() => onClick(event)}>
        {named}
      </button>
    );
  }
  return (
    <div data-slot="calendar-event" data-variant={variant} aria-label={label} role="group" title={label} className={classes} style={style}>
      {content}
    </div>
  );
}
