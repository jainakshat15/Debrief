"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

export interface SwitchProps extends ComponentProps<typeof SwitchPrimitive.Root> {
  label?: ReactNode;
  description?: ReactNode;
  /** Put the switch at the end of the row (settings lists). */
  labelPosition?: "start" | "end";
  size?: "sm" | "md";
}

/** An on/off setting that applies immediately. For choices submitted with a form prefer Checkbox. */
export function Switch({ label, description, labelPosition = "end", size = "md", className, id, ...props }: SwitchProps) {
  const auto = useId();
  const wired = useFieldControlProps({ id, ...props });
  const controlId = wired.id ?? `switch-${auto}`;
  const descId = description ? `${controlId}-desc` : undefined;
  const control = (
    <SwitchPrimitive.Root
      data-slot="switch"
      {...props}
      id={controlId}
      disabled={wired.disabled}
      aria-describedby={[wired["aria-describedby"], descId].filter(Boolean).join(" ") || undefined}
      className={cn(
        "peer relative inline-flex shrink-0 items-center rounded-full border border-transparent bg-line-strong transition-colors duration-(--motion-fast)",
        "focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent",
        size === "md" ? "h-6 w-10" : "h-5 w-8",
        !label && className,
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none block rounded-full bg-surface shadow-xs transition-transform duration-(--motion-fast) ease-standard data-[state=unchecked]:translate-x-0.5",
          size === "md" ? "size-5 data-[state=checked]:translate-x-[18px]" : "size-4 data-[state=checked]:translate-x-3.5",
        )}
      />
    </SwitchPrimitive.Root>
  );
  if (!label) return control;
  return (
    <div
      data-slot="switch-field"
      className={cn("flex items-start gap-3 max-md:min-h-10 max-md:items-center", labelPosition === "start" && "justify-between", className)}
    >
      {labelPosition === "end" && <span className="flex h-6 items-center">{control}</span>}
      <div className="grid min-w-0 gap-0.5">
        <label htmlFor={controlId} className="cursor-pointer text-[0.9375rem] font-medium leading-6 text-ink">
          {label}
        </label>
        {description && (
          <p id={descId} className="text-caption text-ink-3">
            {description}
          </p>
        )}
      </div>
      {labelPosition === "start" && <span className="flex h-6 items-center">{control}</span>}
    </div>
  );
}
