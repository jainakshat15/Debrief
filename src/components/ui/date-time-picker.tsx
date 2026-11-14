"use client";

import { useState, type ReactNode } from "react";
import { cn } from "./cn";
import { DatePicker } from "./date-picker";
import { useField } from "./field";
import { TimePicker } from "./time-picker";
import { useViewerLocale, wallClockIn } from "./viewer-locale";

export interface DateTimePickerProps {
  value?: Date | null;
  defaultValue?: Date | null;
  onValueChange?: (value: Date | null) => void;
  min?: Date;
  max?: Date;
  stepMinutes?: number;
  /** Time used when a day is picked before a time (default "09:00"). */
  defaultTime?: string;
  /** Small note under the controls, e.g. "Times are in Asia/Kolkata". */
  timeZoneNote?: ReactNode;
  disabled?: boolean;
  locale?: string;
  className?: string;
  /** Names for each part (screen readers), e.g. "Class date" / "Start time". */
  dateLabel?: string;
  timeLabel?: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** A day and a time of day, combined into one local Date. */
export function DateTimePicker({
  value,
  defaultValue = null,
  onValueChange,
  min,
  max,
  stepMinutes = 5,
  defaultTime = "09:00",
  timeZoneNote,
  disabled,
  locale,
  className,
  dateLabel = "Date",
  timeLabel = "Time",
}: DateTimePickerProps) {
  const field = useField();
  const viewer = useViewerLocale();
  const [inner, setInner] = useState<Date | null>(defaultValue);
  const current = value === undefined ? inner : value;
  const time = current ? `${pad(current.getHours())}:${pad(current.getMinutes())}` : "";

  const set = (next: Date | null) => {
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  };

  return (
    <div data-slot="date-time-picker" role="group" aria-labelledby={field?.labelId} className={cn("grid min-w-0 gap-1", className)}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 max-[360px]:grid-cols-1">
        <DatePicker
          id={field?.id}
          aria-label={dateLabel}
          aria-describedby={field?.describedBy}
          aria-invalid={field?.invalid || undefined}
          value={current}
          min={min}
          max={max}
          disabled={disabled}
          locale={locale}
          onValueChange={(day) => {
            if (!day) return set(null);
            const [h, m] = (time || defaultTime).split(":").map(Number);
            set(new Date(day.getFullYear(), day.getMonth(), day.getDate(), h ?? 9, m ?? 0));
          }}
        />
        <TimePicker
          id={field ? `${field.id}-time` : undefined}
          aria-label={timeLabel}
          aria-invalid={field?.invalid || undefined}
          value={time}
          disabled={disabled}
          stepMinutes={stepMinutes}
          onValueChange={(t) => {
            const [h, m] = t.split(":").map(Number);
            if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return;
            const base = current ?? wallClockIn(viewer.timeZone);
            set(new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m));
          }}
        />
      </div>
      {timeZoneNote && <p className="text-caption text-ink-3">{timeZoneNote}</p>}
    </div>
  );
}
