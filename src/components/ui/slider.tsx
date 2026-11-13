"use client";

import { useState, type ComponentProps } from "react";
import { Slider as SliderPrimitive } from "radix-ui";
import { cn } from "./cn";
import { useField } from "./field";

export interface SliderProps extends ComponentProps<typeof SliderPrimitive.Root> {
  /** Accessible name for each thumb (required outside a Field), e.g. "Pass mark". */
  "aria-label"?: string;
  /** Format the visible/announced value (e.g. v => `${v}%`). */
  formatValue?: (value: number) => string;
  /** Show the current value(s) next to the slider. */
  showValue?: boolean;
}

/** Choose a number (or range) by dragging; arrow keys, Page Up/Down and Home/End work. */
export function Slider({
  className,
  formatValue = String,
  showValue = false,
  value,
  defaultValue,
  onValueChange,
  "aria-label": ariaLabel,
  ...props
}: SliderProps) {
  const field = useField();
  const [inner, setInner] = useState<number[]>(defaultValue ?? [props.min ?? 0]);
  const values = value ?? inner;
  return (
    <div data-slot="slider" className={cn("flex min-w-0 items-center gap-3", className)}>
      <SliderPrimitive.Root
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => {
          setInner(next);
          onValueChange?.(next);
        }}
        className="relative flex h-6 w-full min-w-0 touch-none select-none items-center data-[disabled]:opacity-50 max-md:h-10"
        {...props}
      >
        <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset">
          <SliderPrimitive.Range className="absolute h-full rounded-full bg-accent" />
        </SliderPrimitive.Track>
        {values.map((v, i) => (
          <SliderPrimitive.Thumb
            key={i}
            id={i === 0 ? field?.id : undefined}
            aria-label={ariaLabel}
            aria-labelledby={!ariaLabel && field ? field.labelId : undefined}
            aria-describedby={field?.describedBy}
            aria-valuetext={formatValue(v)}
            className="block size-5 rounded-full border-2 border-accent bg-surface shadow-xs transition-[box-shadow] focus-visible:focus-ring max-md:size-6"
          />
        ))}
      </SliderPrimitive.Root>
      {showValue && (
        <output className="min-w-10 text-right text-small font-semibold text-ink tabular" aria-hidden>
          {values.map(formatValue).join("–")}
        </output>
      )}
    </div>
  );
}
