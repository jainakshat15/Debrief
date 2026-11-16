"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "./cn";
import { CalendarEventChip } from "./calendar-event";
import { dateKey, layoutDayEvents, minutesFromMidnight, sameDay, weekDays, type CalendarEvent } from "./calendar-utils";
import { IconButton } from "./icon-button";
import { useIsPhone } from "./use-media-query";
import { useViewerLocale, wallClockIn } from "./viewer-locale";

export interface CalendarWeekProps {
  /** First day of the week to show (use startOfWeek()). */
  weekStart: Date;
  events: readonly CalendarEvent[];
  /** First hour shown (0–23). */
  startHour?: number;
  /** Hour the grid ends at (1–24). */
  endHour?: number;
  onEventClick?: (event: CalendarEvent) => void;
  /** Makes each hour slot a button (e.g. "Schedule a class at 9:00"). */
  onSlotClick?: (start: Date) => void;
  /** Current time for the "now" line and today highlight (defaults to now in the viewer's time zone). */
  now?: Date;
  locale?: string;
  /** Height of one hour row in px. */
  hourHeight?: number;
  className?: string;
}

/** Week time grid. Overlapping events sit side by side. Phones show one day at a time. */
export function CalendarWeek({
  weekStart,
  events,
  startHour = 7,
  endHour = 22,
  onEventClick,
  onSlotClick,
  now: nowProp,
  locale: localeProp,
  hourHeight = 44,
  className,
}: CalendarWeekProps) {
  const isPhone = useIsPhone();
  const viewer = useViewerLocale();
  const locale = localeProp ?? viewer.locale;
  const [fallbackNow] = useState(() => wallClockIn(viewer.timeZone));
  const now = nowProp ?? fallbackNow;
  const days = useMemo(() => weekDays(weekStart), [weekStart]);
  const todayIndex = days.findIndex((d) => sameDay(d, now));
  const [dayIndex, setDayIndex] = useState(todayIndex >= 0 ? todayIndex : 0);
  const shownDays = isPhone ? days.slice(dayIndex, dayIndex + 1) : days;

  const first = Math.max(0, Math.min(23, startHour));
  const last = Math.max(first + 1, Math.min(24, endHour));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const gridMinStart = first * 60;
  const gridMinEnd = last * 60;
  const pxPerMin = hourHeight / 60;

  const headFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const longFmt = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const hourFmt = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const slotFmt = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  const cols = `56px repeat(${shownDays.length}, minmax(${isPhone ? 0 : 110}px, 1fr))`;
  const nowMin = minutesFromMidnight(now);
  const showNow = nowMin >= gridMinStart && nowMin <= gridMinEnd;
  const currentDay = days[dayIndex];
  // Deadlines are moments, not slots: they sit in a "Due" row above the hours.
  const timed = events.filter((e) => !e.due);
  const dueByDay = shownDays.map((day) => events.filter((e) => e.due && sameDay(e.start, day)));
  const hasDue = dueByDay.some((list) => list.length > 0);

  return (
    <div data-slot="calendar-week" className={cn("grid min-w-0 gap-2", className)}>
      {isPhone && currentDay && (
        <div className="flex items-center justify-between gap-2">
          <IconButton label="Previous day" icon={<ChevronLeft />} disabled={dayIndex === 0} onClick={() => setDayIndex((i) => Math.max(0, i - 1))} />
          <p className="text-h4" aria-live="polite">
            {longFmt.format(currentDay)}
          </p>
          <IconButton label="Next day" icon={<ChevronRight />} disabled={dayIndex === 6} onClick={() => setDayIndex((i) => Math.min(6, i + 1))} />
        </div>
      )}
      <div className="min-w-0 overflow-x-auto overscroll-x-contain rounded-md border border-line bg-surface">
        <div className={cn("grid", !isPhone && "min-w-[820px]")} style={{ gridTemplateColumns: cols }}>
          {/* header row */}
          <div aria-hidden className="border-b border-line bg-surface-2" />
          {shownDays.map((day) => {
            const isToday = sameDay(day, now);
            return (
              <div
                key={`h-${dateKey(day)}`}
                className="grid justify-items-center border-b border-l border-line bg-surface-2 px-1.5 py-1.5 text-ink-2"
                aria-label={`${longFmt.format(day)}${isToday ? ", today" : ""}`}
                role="heading"
                aria-level={3}
              >
                <span aria-hidden className="text-caption tracking-[0.06em] uppercase">
                  {headFmt.format(day)}
                </span>
                <b aria-hidden className={cn("font-display text-h3 font-bold text-ink", isToday && "text-accent-ink")}>
                  {day.getDate()}
                </b>
              </div>
            );
          })}

          {hasDue && (
            <>
              <div className="border-b border-line bg-surface-2 px-1.5 py-1.5 text-right text-caption text-ink-2">Due</div>
              {shownDays.map((day, i) => (
                <div key={`d-${dateKey(day)}`} className="grid min-w-0 content-start gap-1 border-b border-l border-line p-1">
                  {dueByDay[i]?.map((event) => (
                    <CalendarEventChip key={event.id} event={event} onClick={onEventClick} locale={locale} />
                  ))}
                </div>
              ))}
            </>
          )}

          {/* hour labels */}
          <div aria-hidden className="grid" style={{ gridAutoRows: `${hourHeight}px` }}>
            {hours.map((h) => (
              <span key={h} className="-translate-y-[7px] px-1.5 text-right text-[0.6875rem] text-ink-3 tabular">
                {h === first ? "" : hourFmt.format(new Date(2000, 0, 1, h))}
              </span>
            ))}
          </div>

          {/* day columns */}
          {shownDays.map((day) => {
            const isToday = sameDay(day, now);
            const positioned = layoutDayEvents(timed, day).filter((p) => p.endMin > gridMinStart && p.startMin < gridMinEnd);
            return (
              <div
                key={`c-${dateKey(day)}`}
                className={cn("relative grid min-w-0 border-l border-line", isToday && "bg-accent-soft/45")}
                style={{ gridAutoRows: `${hourHeight}px` }}
              >
                {hours.map((h) => {
                  const slotStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h);
                  return onSlotClick ? (
                    <button
                      key={h}
                      type="button"
                      aria-label={`Add at ${slotFmt.format(slotStart)}`}
                      onClick={() => onSlotClick(slotStart)}
                      className="border-b border-line hover:bg-accent-soft focus-visible:focus-ring-inset"
                    />
                  ) : (
                    <div key={h} aria-hidden className="border-b border-line" />
                  );
                })}
                {positioned.map(({ event, startMin, endMin, column, columns }) => {
                  const top = (Math.max(startMin, gridMinStart) - gridMinStart) * pxPerMin;
                  const height = Math.max(18, (Math.min(endMin, gridMinEnd) - Math.max(startMin, gridMinStart)) * pxPerMin - 2);
                  return (
                    <CalendarEventChip
                      key={event.id}
                      event={event}
                      onClick={onEventClick}
                      locale={locale}
                      layout={height < 38 ? "compact" : "block"}
                      className={cn("absolute z-(--z-raised) px-1.5", height < 38 ? "items-start py-0.5" : "py-0.75")}
                      style={{
                        top,
                        height,
                        left: `calc(${(column / columns) * 100}% + 2px)`,
                        width: `calc(${100 / columns}% - 4px)`,
                      }}
                    />
                  );
                })}
                {isToday && showNow && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute right-0 left-0 z-(--z-raised) h-0.5 bg-danger before:absolute before:-top-[3px] before:-left-1 before:size-2 before:rounded-full before:bg-danger before:content-['']"
                    style={{ top: (nowMin - gridMinStart) * pxPerMin }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {isPhone && (
        <div className="flex justify-center gap-1" role="group" aria-label="Choose a day">
          {days.map((d, i) => (
            <button
              key={dateKey(d)}
              type="button"
              aria-pressed={i === dayIndex}
              aria-label={longFmt.format(d)}
              onClick={() => setDayIndex(i)}
              className={cn(
                "grid h-10 min-w-10 place-items-center rounded-sm text-small font-semibold text-ink-2 focus-visible:focus-ring",
                i === dayIndex ? "bg-accent text-accent-contrast" : "hover:bg-surface-2",
                sameDay(d, now) && i !== dayIndex && "text-accent-ink",
              )}
            >
              {d.getDate()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
