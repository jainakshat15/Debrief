import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

const spinnerVariants = cva("inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent", {
  variants: {
    size: {
      xs: "size-3",
      sm: "size-4",
      md: "size-5",
      lg: "size-8 border-[3px]",
    },
  },
  defaultVariants: { size: "sm" },
});

export interface SpinnerProps extends Omit<ComponentProps<"span">, "children">, VariantProps<typeof spinnerVariants> {
  /** Announced to screen readers. Pass `null` when the spinner is decorative (e.g. inside a busy button). */
  label?: string | null;
}

/** Indeterminate loading indicator. Inherits the current text colour. */
export function Spinner({ size, label = "Loading", className, ...props }: SpinnerProps) {
  const decorative = label === null;
  return (
    <span
      data-slot="spinner"
      role={decorative ? undefined : "status"}
      aria-hidden={decorative ? true : undefined}
      className={cn("inline-flex items-center", className)}
      {...props}
    >
      <span className={spinnerVariants({ size })} />
      {!decorative && <span className="sr-only">{label}</span>}
    </span>
  );
}
