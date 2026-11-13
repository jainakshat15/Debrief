"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { Check, Minus } from "lucide-react";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

export interface CheckboxProps extends ComponentProps<typeof CheckboxPrimitive.Root> {
  /** Visible label next to the box. Without it, pass aria-label or wrap in a Field. */
  label?: ReactNode;
  description?: ReactNode;
}

const boxClass = cn(
  "peer inline-grid size-[18px] shrink-0 place-items-center rounded-xs border-[1.5px] border-line-strong bg-surface text-accent-contrast",
  "transition-colors duration-(--motion-fast) focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50",
  "data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent",
  "aria-invalid:border-danger",
);

/** A checkbox (supports `checked="indeterminate"`). */
export function Checkbox({ label, description, className, id, ...props }: CheckboxProps) {
  const auto = useId();
  const wired = useFieldControlProps({ id, ...props });
  const controlId = wired.id ?? `cb-${auto}`;
  const descId = description ? `${controlId}-desc` : undefined;
  const box = (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      {...props}
      id={controlId}
      aria-describedby={[wired["aria-describedby"], descId].filter(Boolean).join(" ") || undefined}
      aria-invalid={wired["aria-invalid"]}
      disabled={wired.disabled}
      required={wired.required}
      className={cn(boxClass, !label && className)}
    >
      <CheckboxPrimitive.Indicator className="grid place-items-center">
        {props.checked === "indeterminate" ? <Minus aria-hidden className="size-3.5" strokeWidth={3} /> : <Check aria-hidden className="size-3.5" strokeWidth={3} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
  if (!label) return box;
  return (
    <div data-slot="checkbox-field" className={cn("flex items-start gap-2.5 max-md:min-h-10 max-md:items-center", className)}>
      <span className="flex h-6 items-center">{box}</span>
      <div className="grid min-w-0 gap-0.5">
        <label htmlFor={controlId} className="cursor-pointer text-[0.9375rem] leading-6 text-ink peer-disabled:cursor-not-allowed">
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

/** A bordered, clickable checkbox row (choices like features or batches). Highlights when checked. */
export function CheckboxCard({ label, description, className, id, ...props }: CheckboxProps & { label: ReactNode }) {
  const auto = useId();
  const controlId = id ?? `cbc-${auto}`;
  const descId = description ? `${controlId}-desc` : undefined;
  return (
    <label
      htmlFor={controlId}
      data-slot="checkbox-card"
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-sm border border-line bg-surface px-3 py-2.5 transition-colors",
        "hover:border-line-strong has-[[data-state=checked]]:border-accent has-[[data-state=checked]]:bg-accent-soft",
        "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:focus-ring",
        className,
      )}
    >
      <span className="flex h-6 items-center">
        <CheckboxPrimitive.Root
          id={controlId}
          aria-describedby={descId}
          className={cn(boxClass, "focus-visible:outline-none")}
          {...props}
        >
          <CheckboxPrimitive.Indicator className="grid place-items-center">
            {props.checked === "indeterminate" ? <Minus aria-hidden className="size-3.5" strokeWidth={3} /> : <Check aria-hidden className="size-3.5" strokeWidth={3} />}
          </CheckboxPrimitive.Indicator>
        </CheckboxPrimitive.Root>
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-[0.9375rem] font-semibold leading-6 text-ink">{label}</span>
        {description && (
          <span id={descId} className="text-caption text-ink-2">
            {description}
          </span>
        )}
      </span>
    </label>
  );
}
