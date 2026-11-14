"use client";

import { useMemo, useState, type ReactNode } from "react";
import { cn } from "./cn";
import { CalendarEventChip } from "./calendar-event";
import {
  TONE_CLASSES,
  dateKey,
  eventsOnDay,
  formatTime,
  monthMatrix,
  sameDay,
  sameMonth,
  type CalendarEvent,
  type WeekStart,
} from "./calendar-utils";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { useIsPhone } from "./use-media-query";
import { useViewerLocale, wallClockIn } from "./viewer-locale";

export interface CalendarMonthProps {
  /** Any date inside the month to show. */
  month: Date;
  events: readonly CalendarEvent[];
  onEventClick?: (event: CalendarEvent) => void;
  /** Called when a day number is chosen (e.g. to open the day or schedule a class). */
  onDayClick?: (day: Date) => void;
  /** Controlled selected day (phones list this day's events under the grid). */
  selectedDate?: Date;
  onSelectedDateChange?: (day: Date) => void;
  weekStartsOn?: WeekStart;
  locale?: string;
  /** Custom event rendering in desktop cells. */
  renderEvent?: (event: CalendarEvent) => ReactNode;
  /** Events shown per day before "+N more". */
  maxEventsPerDay?: number;
  /** Today's date (pass it for deterministic rendering; defaults to today in the viewer's time zone). */
  today?: Date;
  className?: string;
}

/** Month grid. Desktop shows event chips per day; phones show dots and the selected day's list. */
export function CalendarMonth({
  month,
  events,
  onEventClick,
  onDayClick,
  selectedDate,
  onSelectedDateChange,
  weekStartsOn = 1,
  locale: localeProp,
  renderEvent,
  maxEventsPerDay = 3,
  today: todayProp,
  className,
}: CalendarMonthProps) {
  const isPhone = useIsPhone();
  const viewer = useViewerLocale();
  const locale = localeProp ?? viewer.locale;
  const [fallbackToday] = useState(() => wallClockIn(viewer.timeZone));
  const today = todayProp ?? fallbackToday;
  const weeks = useMemo(() => monthMatrix(month, weekStartsOn), [month, weekStartsOn]);
  const [innerSelected, setInnerSelected] = useState<Date>(() => (sameMonth(today, month) ? today : new Date(month.getFullYear(), month.getMonth(), 1)));
  const selected = selectedDate ?? innerSelected;
  const select = (day: Date) => {
    if (selectedDate === undefined) setInnerSelected(day);
    onSelectedDateChange?.(day);
  };

  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: isPhone ? "narrow" : "short" });
  const dayLabelFmt = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const monthFmt = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const firstWeek = weeks[0] ?? [];
  const selectedEvents = eventsOnDay(events, selected);

  return (
    <div data-slot="calendar-month" className={cn("grid min-w-0 gap-3", className)}>
      <div role="group" aria-label={monthFmt.format(month)} className="grid grid-cols-7 overflow-hidden rounded-md border border-line">
        {firstWeek.map((d) => (
          <div
            key={`dow-${d.getDay()}`}
            aria-hidden
            className="border-b border-line bg-surface-2 px-2 py-2 text-caption font-strong tracking-[0.06em] text-ink-3 uppercase max-sm:px-0.5 max-sm:text-center"
          >
            {weekdayFmt.format(d)}
          </div>
        ))}
        {weeks.flat().map((day, i) => {
          const inMonth = sameMonth(day, month);
          const isToday = sameDay(day, today);
          const isSelected = sameDay(day, selected);
          const dayEvents = eventsOnDay(events, day);
          const shown = dayEvents.slice(0, maxEventsPerDay);
          const more = dayEvents.length - shown.length;
          const lastCol = i % 7 === 6;
          const lastRow = i >= weeks.length * 7 - 7;
          const label = `${dayLabelFmt.format(day)}${isToday ? ", today" : ""}, ${dayEvents.length === 0 ? "no events" : `${dayEvents.length} ${dayEvents.length === 1 ? "event" : "events"}`}`;
          return (
            <div
              key={dateKey(day)}
              role="group"
              aria-label={label}
              data-today={isToday || undefined}
              className={cn(
                "grid min-w-0 grid-rows-[auto_1fr] gap-1 bg-surface p-1.5 min-h-28 max-sm:min-h-14 max-sm:p-1",
                !lastCol && "border-r border-line",
                !lastRow && "border-b border-line",
                !inMonth && "bg-surface-2",
                isPhone && isSelected && "bg-accent-soft",
              )}
            >
              <button
                type="button"
                aria-label={label}
                aria-pressed={isPhone ? isSelected : undefined}
                onClick={() => {
                  select(day);
                  onDayClick?.(day);
                }}
                className={cn(
                  "grid size-6.5 place-items-center rounded-full text-small font-strong tabular hover:bg-surface-2 focus-visible:focus-ring max-sm:size-7 max-sm:justify-self-center",
                  inMonth ? "text-ink" : "text-ink-3",
                  isToday && "bg-accent text-accent-contrast hover:bg-accent-hover",
                )}
              >
                {day.getDate()}
              </button>
              {isPhone ? (
                dayEvents.length > 0 && (
                  <span aria-hidden className="flex flex-wrap justify-center gap-0.5">
                    {dayEvents.slice(0, 3).map((e) => (
                      <i key={e.id} className={cn("block size-1.5 rounded-full", TONE_CLASSES[e.tone ?? "accent"].dot)} />
                    ))}
                    {dayEvents.length > 3 && <i className="block text-[0.5625rem] leading-1.5 font-bold text-ink-3 not-italic">+</i>}
                  </span>
                )
              ) : (
                <ul className="m-0 grid min-w-0 list-none content-start gap-0.75 p-0">
                  {shown.map((event) => (
                    <li key={event.id} className="min-w-0">
                      {renderEvent ? renderEvent(event) : <CalendarEventChip event={event} onClick={onEventClick} locale={locale} />}
                    </li>
                  ))}
                  {more > 0 && (
                    <li>
                      <Popover>
                        <PopoverTrigger asChild>
                          <button type="button" className="rounded-xs px-1 text-left text-caption font-semibold text-ink-2 hover:text-accent-ink focus-visible:focus-ring">
                            +{more} more<span className="sr-only"> on {dayLabelFmt.format(day)}</span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="grid w-64 gap-2 p-3">
                          <p className="text-small font-semibold">{dayLabelFmt.format(day)}</p>
                          <ul className="m-0 grid list-none gap-1 p-0">
                            {dayEvents.map((event) => (
                              <li key={event.id}>
                                <CalendarEventChip event={event} onClick={onEventClick} locale={locale} />
                              </li>
                            ))}
                          </ul>
                        </PopoverContent>
                      </Popover>
                    </li>
                  )}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {isPhone && (
        <section aria-label={`Events on ${dayLabelFmt.format(selected)}`} aria-live="polite" className="grid gap-2">
          <h3 className="text-h4">{dayLabelFmt.format(selected)}</h3>
          {selectedEvents.length === 0 ? (
            <p className="text-small text-ink-3">Nothing scheduled.</p>
          ) : (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {selectedEvents.map((event) => (
                <li key={event.id}>
                  <CalendarEventChip
                    event={event}
                    onClick={onEventClick}
                    locale={locale}
                    layout="block"
                    className="w-full gap-0.5 px-3 py-2 text-small"
                  >
                    <span className="font-mono text-caption font-medium text-ink-2 tabular">
                      {formatTime(event.start, locale)} – {formatTime(event.end, locale)}
                    </span>
                    <span className="min-w-0">{event.title}</span>
                    {event.subtitle && <span className="font-medium text-ink-2">{event.subtitle}</span>}
                  </CalendarEventChip>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
