"use client";

import { useState, type ReactNode } from "react";
import { ToggleGroup } from "radix-ui";
import { cva } from "class-variance-authority";
import { cn } from "./cn";

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Accessible name when the label is icon-only. */
  "aria-label"?: string;
}

const itemVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] font-semibold text-ink-2 transition-colors duration-(--motion-fast)",
    "hover:text-ink focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-50",
    "data-[state=on]:bg-surface data-[state=on]:text-ink data-[state=on]:shadow-xs [&_svg]:size-4",
  ],
  {
    variants: {
      size: {
        sm: "h-[calc(var(--control-h-sm)-6px)] px-2.5 text-small",
        md: "h-[calc(var(--control-h)-6px)] px-3 text-[0.875rem]",
      },
      fullWidth: { true: "flex-1" },
    },
    defaultVariants: { size: "md" },
  },
);

export interface SegmentedControlProps<V extends string = string> {
  options: SegmentedOption<V>[];
  value?: V;
  defaultValue?: V;
  onValueChange?: (value: V) => void;
  /** Accessible name of the group, e.g. "View". */
  "aria-label": string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Switch between 2–5 views or modes (e.g. List / Calendar). Scrolls sideways on narrow screens. */
export function SegmentedControl<V extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  size = "md",
  fullWidth = false,
  disabled,
  className,
  "aria-label": ariaLabel,
}: SegmentedControlProps<V>) {
  const valid = new Set<string>(options.map((o) => o.value));
  const [inner, setInner] = useState<V | undefined>(defaultValue);
  const current = value ?? inner;
  return (
    <ToggleGroup.Root
      type="single"
      data-slot="segmented-control"
      aria-label={ariaLabel}
      value={current ?? ""}
      disabled={disabled}
      onValueChange={(next) => {
        // Radix allows deselecting; a segmented control always keeps one value.
        if (!next || !valid.has(next)) return;
        const typed = next as V;
        setInner(typed);
        onValueChange?.(typed);
      }}
      className={cn(
        "scrollbar-none inline-flex max-w-full gap-0.5 overflow-x-auto rounded-sm bg-surface-2 p-[3px]",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          aria-label={o["aria-label"]}
          className={itemVariants({ size, fullWidth })}
        >
          {o.icon}
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
