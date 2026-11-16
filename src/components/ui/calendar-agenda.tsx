"use client";

import { useMemo, useState, type ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "./cn";
import { useViewerLocale, wallClockIn } from "./viewer-locale";
import { TONE_CLASSES, addDays, dateKey, eventsOnDay, formatTime, sameDay, startOfDay, type CalendarEvent } from "./calendar-utils";

export interface CalendarAgendaProps {
  events: readonly CalendarEvent[];
  /** First day to list (defaults to today). */
  from?: Date;
  /** Number of days to cover (defaults to 14). Only days with events are listed. */
  days?: number;
  onEventClick?: (event: CalendarEvent) => void;
  /** Actions shown at the end of an event row (e.g. a "Start class" button). */
  renderActions?: (event: CalendarEvent) => ReactNode;
  /** Shown when nothing falls in the range. */
  emptyState?: ReactNode;
  today?: Date;
  locale?: string;
  className?: string;
}

function durationLabel(event: CalendarEvent): string {
  if (event.due) return "Due";
  const mins = Math.max(0, Math.round((event.end.getTime() - event.start.getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** A day-by-day list of events (the phone-friendly calendar view). */
export function CalendarAgenda({
  events,
  from,
  days = 14,
  onEventClick,
  renderActions,
  emptyState,
  today: todayProp,
  locale: localeProp,
  className,
}: CalendarAgendaProps) {
  const viewer = useViewerLocale();
  const locale = localeProp ?? viewer.locale;
  const [fallbackToday] = useState(() => wallClockIn(viewer.timeZone));
  const today = todayProp ?? fallbackToday;
  const start = startOfDay(from ?? today);
  const startKey = start.getTime();

  const groups = useMemo(() => {
    const out: { day: Date; items: CalendarEvent[] }[] = [];
    const base = new Date(startKey);
    for (let i = 0; i < days; i++) {
      const day = addDays(base, i);
      const items = eventsOnDay(events, day);
      if (items.length > 0) out.push({ day, items });
    }
    return out;
  }, [events, startKey, days]);

  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const monthFmt = new Intl.DateTimeFormat(locale, { month: "short" });
  const longFmt = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });

  if (groups.length === 0) {
    return (
      <div data-slot="calendar-agenda" className={className}>
        {emptyState ?? <p className="py-6 text-center text-small text-ink-3">Nothing scheduled in this period.</p>}
      </div>
    );
  }

  return (
    <ol data-slot="calendar-agenda" className={cn("m-0 grid list-none p-0", className)}>
      {groups.map(({ day, items }) => {
        const isToday = sameDay(day, today);
        const isPast = day.getTime() < startOfDay(today).getTime();
        return (
          <li
            key={dateKey(day)}
            className={cn("flex gap-4 border-b border-line px-1 py-3.5 last:border-b-0 max-sm:flex-col max-sm:gap-2", isPast && "opacity-80")}
          >
            <h3 className="sr-only">{`${longFmt.format(day)}${isToday ? ", today" : ""}`}</h3>
            <div aria-hidden className="grid w-21 shrink-0 content-start gap-0.5 max-sm:flex max-sm:w-auto max-sm:items-baseline max-sm:gap-2">
              <b className={cn("font-display text-[1.5rem] leading-none font-bold", isToday && "text-accent-ink")}>{day.getDate()}</b>
              <span className="text-small text-ink-2">
                {isToday ? "Today" : weekdayFmt.format(day)} · {monthFmt.format(day)}
              </span>
            </div>
            <ul className="m-0 grid min-w-0 flex-1 list-none gap-2 p-0">
              {items.map((event) => {
                const tone = TONE_CLASSES[event.tone ?? "accent"];
                const planned = event.variant === "planned";
                const titleNode = event.href ? (
                  <NextLink href={event.href} className="font-semibold text-ink hover:underline focus-visible:focus-ring">
                    {event.title}
                  </NextLink>
                ) : onEventClick ? (
                  <button type="button" onClick={() => onEventClick(event)} className="text-left font-semibold text-ink hover:underline focus-visible:focus-ring">
                    {event.title}
                  </button>
                ) : (
                  <span className="font-semibold text-ink">{event.title}</span>
                );
                return (
                  <li
                    key={event.id}
                    data-variant={planned ? "planned" : "solid"}
                    className={cn(
                      "grid grid-cols-[4px_auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-sm px-2.5 py-2 max-sm:grid-cols-[4px_minmax(0,1fr)] max-sm:items-start",
                      planned ? "border border-dashed border-line-strong bg-surface" : "bg-surface-2",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn("w-1 self-stretch rounded-full border-2", tone.bar, planned ? "border-dashed bg-transparent" : tone.dot)}
                    />
                    <span className="w-19 text-small tabular max-sm:col-start-2 max-sm:w-auto">
                      <span className="font-mono">{formatTime(event.start, locale)}</span>
                      <span className="block text-caption text-ink-3 max-sm:ms-1.5 max-sm:inline">{durationLabel(event)}</span>
                    </span>
                    <span className="grid min-w-0 gap-0.5 max-sm:col-start-2">
                      {titleNode}
                      {(event.subtitle || event.status || planned) && (
                        <span className="text-small text-ink-2 [overflow-wrap:anywhere]">
                          {[event.status ?? (planned ? "Planned" : undefined), event.subtitle].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    {renderActions && <span className="flex flex-wrap gap-2 max-sm:col-start-2 max-sm:justify-self-start">{renderActions(event)}</span>}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
