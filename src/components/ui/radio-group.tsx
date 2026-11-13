"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { RadioGroup as RadioPrimitive } from "radix-ui";
import { cn } from "./cn";

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps extends ComponentProps<typeof RadioPrimitive.Root> {
  /** Convenience: render these options. Or pass RadioGroupItem children. */
  options?: RadioOption[];
  /** `default` (dot + label) or `card` (bordered rows, like CheckboxCard). */
  variant?: "default" | "card";
}

/** Pick exactly one of a few visible options. Give it a label: wrap in Fieldset or pass aria-label. */
export function RadioGroup({ options, variant = "default", className, children, orientation = "vertical", ...props }: RadioGroupProps) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group"
      orientation={orientation}
      className={cn(
        "grid gap-2",
        orientation === "horizontal" && "flex flex-wrap gap-x-5",
        variant === "card" && orientation === "horizontal" && "grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2",
        className,
      )}
      {...props}
    >
      {options?.map((o) => (
        <RadioGroupItem key={o.value} value={o.value} label={o.label} description={o.description} disabled={o.disabled} variant={variant} />
      ))}
      {children}
    </RadioPrimitive.Root>
  );
}

export interface RadioGroupItemProps extends ComponentProps<typeof RadioPrimitive.Item> {
  label: ReactNode;
  description?: ReactNode;
  variant?: "default" | "card";
}

export function RadioGroupItem({ label, description, variant = "default", className, id, ...props }: RadioGroupItemProps) {
  const auto = useId();
  const itemId = id ?? `radio-${auto}`;
  const descId = description ? `${itemId}-desc` : undefined;
  const dot = (
    <RadioPrimitive.Item
      id={itemId}
      aria-describedby={descId}
      className={cn(
        "peer inline-grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-line-strong bg-surface",
        "transition-colors focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-accent",
        variant === "card" && "focus-visible:outline-none",
      )}
      {...props}
    >
      <RadioPrimitive.Indicator className="block size-2.5 rounded-full bg-accent" />
    </RadioPrimitive.Item>
  );
  if (variant === "card") {
    return (
      <label
        htmlFor={itemId}
        data-slot="radio-card"
        className={cn(
          "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-sm border border-line bg-surface px-3 py-2.5 transition-colors hover:border-line-strong",
          "has-[[data-state=checked]]:border-accent has-[[data-state=checked]]:bg-accent-soft has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:focus-ring",
          className,
        )}
      >
        <span className="flex h-6 items-center">{dot}</span>
        <span className="grid min-w-0 gap-0.5">
          <span className="text-[0.9375rem] font-semibold leading-6">{label}</span>
          {description && (
            <span id={descId} className="text-caption text-ink-2">
              {description}
            </span>
          )}
        </span>
      </label>
    );
  }
  return (
    <div data-slot="radio-item" className={cn("flex items-start gap-2.5 max-md:min-h-10 max-md:items-center", className)}>
      <span className="flex h-6 items-center">{dot}</span>
      <div className="grid min-w-0 gap-0.5">
        <label htmlFor={itemId} className="cursor-pointer text-[0.9375rem] leading-6 peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
          {label}
        </label>
        {description && (
          <p id={descId} className="text-caption text-ink-3">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
