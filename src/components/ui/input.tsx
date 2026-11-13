"use client";

import type { ComponentProps, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

/** Shared look for text-like controls (inputs, select triggers, date buttons). */
export const controlVariants = cva(
  [
    "w-full min-w-0 rounded-sm border border-line-strong bg-surface text-ink placeholder:text-ink-3",
    "transition-[border-color,box-shadow] duration-(--motion-fast)",
    "focus-visible:border-transparent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-focus",
    "disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60",
    "aria-invalid:border-danger aria-invalid:focus-visible:outline-danger",
  ],
  {
    variants: {
      size: {
        sm: "h-(--control-h-sm) px-2.5 text-small",
        md: "h-(--control-h) px-3 text-[0.9375rem]",
        lg: "h-(--control-h-lg) px-3.5 text-body",
      },
    },
    defaultVariants: { size: "md" },
  },
);

export type ControlSize = NonNullable<VariantProps<typeof controlVariants>["size"]>;

export interface InputProps extends Omit<ComponentProps<"input">, "size">, VariantProps<typeof controlVariants> {
  /** Icon or text inside the control on the left (e.g. a search icon, "₹"). */
  leading?: ReactNode;
  /** Icon, text or a small button inside the control on the right. */
  trailing?: ReactNode;
  /** Class for the wrapper when adornments are used. */
  wrapperClassName?: string;
}

/** Single-line text input. Inside a Field it picks up id, aria-describedby and aria-invalid. */
export function Input({ className, size, leading, trailing, wrapperClassName, type = "text", ...props }: InputProps) {
  const wired = useFieldControlProps(props);
  const input = (
    <input
      data-slot="input"
      type={type}
      {...props}
      {...wired}
      className={cn(controlVariants({ size }), leading ? "pl-9" : undefined, trailing ? "pr-10" : undefined, className)}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div data-slot="input-wrapper" className={cn("relative flex min-w-0 items-center", wrapperClassName)}>
      {leading && (
        <span className="pointer-events-none absolute left-3 inline-flex items-center text-ink-3 [&_svg]:size-4">{leading}</span>
      )}
      {input}
      {trailing && <span className="absolute right-1.5 inline-flex items-center text-ink-3 [&_svg]:size-4">{trailing}</span>}
    </div>
  );
}
