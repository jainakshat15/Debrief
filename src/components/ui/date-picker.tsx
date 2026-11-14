"use client";

import { useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { CalendarDays, X } from "lucide-react";
import { cn } from "./cn";
import { CalendarGrid, fromISODate, toISODate } from "./calendar-grid";
import { startOfDay } from "./calendar-utils";
import { useField, useFieldControlProps } from "./field";
import { controlVariants, type ControlSize } from "./input";
import { popoverSurface } from "./popover";
import { useIsPhone } from "./use-media-query";
import { useViewerLocale } from "./viewer-locale";

export interface DatePickerProps {
  /** Selected day (local, time ignored). */
  value?: Date | null;
  defaultValue?: Date | null;
  onValueChange?: (date: Date | null) => void;
  min?: Date;
  max?: Date;
  isDateDisabled?: (date: Date) => boolean;
  placeholder?: string;
  /** Show a clear button when a date is chosen. */
  clearable?: boolean;
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  locale?: string;
  /** Intl options for the trigger text. */
  format?: Intl.DateTimeFormatOptions;
  /** Use the native date input on phones (default true). */
  nativeOnPhone?: boolean;
  size?: ControlSize;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

const DEFAULT_FORMAT: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" };

/** Choose a day. Popover calendar on desktop, the phone's own date picker on phones. */
export function DatePicker({
  value,
  defaultValue = null,
  onValueChange,
  min,
  max,
  isDateDisabled,
  placeholder = "Pick a date",
  clearable = false,
  weekStartsOn = 1,
  locale: localeProp,
  format = DEFAULT_FORMAT,
  nativeOnPhone = true,
  size = "md",
  disabled,
  id,
  name,
  className,
  ...aria
}: DatePickerProps) {
  const wired = useFieldControlProps({ id, disabled, "aria-describedby": aria["aria-describedby"], "aria-invalid": aria["aria-invalid"] });
  const field = useField();
  const isPhone = useIsPhone();
  const viewerLocale = useViewerLocale().locale;
  const locale = localeProp ?? viewerLocale;
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState<Date | null>(defaultValue);
  const current = value === undefined ? inner : value;

  const set = (next: Date | null) => {
    const day = next ? startOfDay(next) : null;
    if (value === undefined) setInner(day);
    onValueChange?.(day);
  };

  const hidden = name ? <input type="hidden" name={name} value={current ? toISODate(current) : ""} /> : null;

  if (isPhone && nativeOnPhone) {
    return (
      <>
        <input
          data-slot="date-picker"
          type="date"
          {...wired}
          aria-label={aria["aria-label"]}
          value={current ? toISODate(current) : ""}
          min={min ? toISODate(min) : undefined}
          max={max ? toISODate(max) : undefined}
          onChange={(e) => set(fromISODate(e.target.value))}
          className={cn(controlVariants({ size }), className)}
        />
        {hidden}
      </>
    );
  }

  const text = current ? new Intl.DateTimeFormat(locale, format).format(current) : placeholder;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <div data-slot="date-picker" className={cn("relative flex min-w-0", className)}>
        <PopoverPrimitive.Trigger
          type="button"
          {...wired}
          aria-label={aria["aria-label"] ? `${aria["aria-label"]}: ${text}` : undefined}
          // Name = field label + current value (a <label for> alone would hide the chosen date).
          aria-labelledby={!aria["aria-label"] && field && wired.id ? `${field.labelId} ${wired.id}` : undefined}
          aria-haspopup="dialog"
          className={cn(
            controlVariants({ size }),
            "flex items-center gap-2 text-left",
            !current && "text-ink-3",
            clearable && current && "pr-10",
          )}
        >
          <CalendarDays aria-hidden className="size-4 shrink-0 text-ink-3" />
          <span className="truncate">{text}</span>
        </PopoverPrimitive.Trigger>
        {clearable && current && !disabled && (
          <button
            type="button"
            aria-label="Clear date"
            onClick={() => set(null)}
            className="absolute right-1.5 top-1/2 inline-grid size-7 -translate-y-1/2 place-items-center rounded-xs text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
        {hidden}
      </div>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label="Choose date"
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(popoverSurface, "z-(--z-popover) p-3")}
        >
          <CalendarGrid
            autoFocus
            value={current}
            min={min}
            max={max}
            isDateDisabled={isDateDisabled}
            weekStartsOn={weekStartsOn}
            locale={locale}
            onSelect={(d) => {
              set(d);
              setOpen(false);
            }}
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
