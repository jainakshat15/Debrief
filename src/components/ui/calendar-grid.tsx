"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { startOfDay, addMonths } from "./calendar-utils";
import { cn } from "./cn";
import { useViewerLocale, wallClockIn } from "./viewer-locale";

/* ---------- date helpers (local, date-only) ---------- */

/** Date-only addDays (drops the time of day). */
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
export function isSameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}
/** `YYYY-MM-DD` for a local date (for native inputs / forms). */
export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Parse `YYYY-MM-DD` as a local date. */
export function fromISODate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface CalendarGridProps {
  value: Date | null;
  onSelect: (date: Date) => void;
  min?: Date;
  max?: Date;
  isDateDisabled?: (date: Date) => boolean;
  /** 0 = Sunday, 1 = Monday (default). */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  locale?: string;
  /** Focus the selected (or today's) day on mount. */
  autoFocus?: boolean;
  className?: string;
}

/** Accessible month grid: arrow keys move by day/week, PageUp/PageDown by month (Shift: year), Home/End to week edges. */
export function CalendarGrid({
  value,
  onSelect,
  min,
  max,
  isDateDisabled,
  weekStartsOn = 1,
  locale: localeProp,
  autoFocus = false,
  className,
}: CalendarGridProps) {
  const viewer = useViewerLocale();
  const locale = localeProp ?? viewer.locale;
  const today = startOfDay(wallClockIn(viewer.timeZone));
  const [focused, setFocused] = useState<Date>(() => startOfDay(value ?? today));
  const gridRef = useRef<HTMLTableElement | null>(null);
  const shouldFocus = useRef(autoFocus);

  const monthLabel = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(focused),
    [focused, locale],
  );
  const dayLabel = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), [locale]);
  const weekdays = useMemo(() => {
    const long = new Intl.DateTimeFormat(locale, { weekday: "long" });
    const short = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 2024-01-07 is a Sunday
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(2024, 0, 7 + ((i + weekStartsOn) % 7));
      return { long: long.format(d), short: short.format(d).slice(0, 2) };
    });
  }, [locale, weekStartsOn]);

  const weeks = useMemo(() => {
    const first = new Date(focused.getFullYear(), focused.getMonth(), 1);
    const offset = (first.getDay() - weekStartsOn + 7) % 7;
    const start = addDays(first, -offset);
    return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
  }, [focused, weekStartsOn]);

  const minDay = min ? startOfDay(min) : null;
  const maxDay = max ? startOfDay(max) : null;
  const disabled = (d: Date) => (minDay !== null && d < minDay) || (maxDay !== null && d > maxDay) || (isDateDisabled?.(d) ?? false);

  useEffect(() => {
    if (!shouldFocus.current) return;
    const cell = gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]');
    cell?.focus();
  }, [focused]);

  const move = (next: Date) => {
    let d = next;
    if (minDay && d < minDay) d = minDay;
    if (maxDay && d > maxDay) d = maxDay;
    shouldFocus.current = true;
    setFocused(d);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    const dayOfWeek = (focused.getDay() - weekStartsOn + 7) % 7;
    const map: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => addDays(focused, -dayOfWeek),
      End: () => addDays(focused, 6 - dayOfWeek),
      PageUp: () => addMonths(focused, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focused, e.shiftKey ? 12 : 1),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      move(fn());
    }
  };

  const navBtn =
    "inline-grid size-8 place-items-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring disabled:opacity-40 max-md:size-10";
  const prevMonth = addMonths(focused, -1);
  const nextMonth = addMonths(focused, 1);
  const prevDisabled = minDay !== null && new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0) < minDay;
  const nextDisabled = maxDay !== null && new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1) > maxDay;

  return (
    <div data-slot="calendar-grid" className={cn("grid gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={navBtn} aria-label="Previous month" disabled={prevDisabled} onClick={() => setFocused(prevMonth)}>
          <ChevronLeft aria-hidden className="size-4" />
        </button>
        <p className="text-h4 font-display" aria-live="polite">
          {monthLabel}
        </p>
        <button type="button" className={navBtn} aria-label="Next month" disabled={nextDisabled} onClick={() => setFocused(nextMonth)}>
          <ChevronRight aria-hidden className="size-4" />
        </button>
      </div>
      <table ref={gridRef} role="grid" aria-label={monthLabel} className="w-full border-collapse" onKeyDown={onKeyDown}>
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w.long} scope="col" abbr={w.long} className="h-8 text-caption font-semibold text-ink-3">
                {w.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={toISODate(week[0] ?? focused)}>
              {week.map((day) => {
                const selected = isSameDay(day, value);
                const isToday = isSameDay(day, today);
                const outside = !isSameMonth(day, focused);
                const off = disabled(day);
                return (
                  <td key={toISODate(day)} className="p-0.5 text-center" aria-selected={selected || undefined} role="gridcell">
                    <button
                      type="button"
                      tabIndex={isSameDay(day, focused) ? 0 : -1}
                      aria-label={dayLabel.format(day)}
                      aria-current={isToday ? "date" : undefined}
                      disabled={off}
                      onClick={() => {
                        setFocused(day);
                        onSelect(day);
                      }}
                      onFocus={() => {
                        if (!isSameDay(day, focused)) setFocused(day);
                      }}
                      className={cn(
                        "inline-grid size-9 place-items-center rounded-sm text-small tabular transition-colors focus-visible:focus-ring max-md:size-10",
                        "hover:bg-surface-2 disabled:pointer-events-none disabled:text-ink-3 disabled:line-through disabled:opacity-50",
                        outside && "text-ink-3",
                        isToday && !selected && "font-bold text-accent-ink ring-1 ring-accent ring-inset",
                        selected && "bg-accent font-semibold text-accent-contrast hover:bg-accent-hover",
                      )}
                    >
                      {day.getDate()}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
