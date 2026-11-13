"use client";

import type { ComponentProps } from "react";
import { cn } from "./cn";
import { Input } from "./input";
import type { ControlSize } from "./input";

export interface TimePickerProps extends Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type" | "size" | "step"> {
  /** `HH:mm` (24h). Empty string when not set. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Minutes between choices (default 5). */
  stepMinutes?: number;
  min?: string;
  max?: string;
  size?: ControlSize;
}

/** Time of day using the browser's own time input (keyboard and phone friendly; shows 12/24h per locale). */
export function TimePicker({ value, defaultValue, onValueChange, stepMinutes = 5, size, className, ...props }: TimePickerProps) {
  return (
    <Input
      data-slot="time-picker"
      type="time"
      value={value}
      defaultValue={defaultValue}
      step={stepMinutes * 60}
      onChange={(e) => onValueChange?.(e.target.value)}
      size={size}
      className={cn(
        "tabular [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60 dark:[&::-webkit-calendar-picker-indicator]:invert",
        className,
      )}
      {...props}
    />
  );
}
