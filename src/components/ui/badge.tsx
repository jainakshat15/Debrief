import type { ComponentProps, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export const badgeVariants = cva(
  "inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        neutral: "",
        accent: "",
        success: "",
        warning: "",
        danger: "",
        info: "",
      },
      variant: {
        soft: "border-transparent",
        solid: "border-transparent",
        outline: "bg-transparent",
      },
      size: {
        sm: "px-2 py-px text-caption",
        md: "px-2.5 py-0.5 text-[0.78rem] leading-[1.4]",
      },
    },
    compoundVariants: [
      { variant: "soft", tone: "neutral", className: "bg-surface-2 text-ink-2" },
      { variant: "soft", tone: "accent", className: "bg-accent-soft text-accent-ink" },
      { variant: "soft", tone: "success", className: "bg-success-soft text-success" },
      { variant: "soft", tone: "warning", className: "bg-warning-soft text-warning" },
      { variant: "soft", tone: "danger", className: "bg-danger-soft text-danger" },
      { variant: "soft", tone: "info", className: "bg-info-soft text-info" },
      { variant: "solid", tone: "neutral", className: "bg-ink-2 text-ink-inverse" },
      { variant: "solid", tone: "accent", className: "bg-accent text-accent-contrast" },
      { variant: "solid", tone: "success", className: "bg-success text-ink-inverse" },
      { variant: "solid", tone: "warning", className: "bg-warning text-ink-inverse" },
      { variant: "solid", tone: "danger", className: "bg-danger text-danger-contrast" },
      { variant: "solid", tone: "info", className: "bg-info text-ink-inverse" },
      { variant: "outline", tone: "neutral", className: "border-line-strong text-ink-2" },
      { variant: "outline", tone: "accent", className: "border-accent text-accent-ink" },
      { variant: "outline", tone: "success", className: "border-success text-success" },
      { variant: "outline", tone: "warning", className: "border-warning text-warning" },
      { variant: "outline", tone: "danger", className: "border-danger text-danger" },
      { variant: "outline", tone: "info", className: "border-info text-info" },
    ],
    defaultVariants: { tone: "neutral", variant: "soft", size: "md" },
  },
);

export interface BadgeProps extends ComponentProps<"span">, VariantProps<typeof badgeVariants> {
  /** Small leading dot in the current colour. `pulse` animates it (live states). */
  dot?: boolean | "pulse";
  icon?: ReactNode;
}

/** A short, non-interactive label: a count, a state, a category. */
export function Badge({ tone, variant, size, dot, icon, className, children, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ tone, variant, size }), className)} {...props}>
      {dot && (
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full bg-current", dot === "pulse" && "animate-pulse")}
        />
      )}
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
