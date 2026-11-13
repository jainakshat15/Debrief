"use client";

import type { ComponentProps, ReactNode } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";

export const cardVariants = cva("min-w-0 rounded-md text-ink", {
  variants: {
    variant: {
      default: "border border-line bg-surface",
      flat: "border border-line bg-surface shadow-none",
      soft: "border border-transparent bg-surface-2",
      elevated: "border border-line bg-surface shadow-sm",
      interactive: [
        "block border border-line bg-surface text-left no-underline transition-[border-color,box-shadow] duration-(--motion-fast)",
        "hover:border-line-strong hover:shadow-sm focus-visible:focus-ring",
      ],
    },
    padding: {
      none: "",
      sm: "p-3",
      md: "p-5 max-sm:p-4",
      lg: "p-6 max-sm:p-4",
    },
  },
  defaultVariants: { variant: "default", padding: "md" },
});

export interface CardProps extends ComponentProps<"div">, VariantProps<typeof cardVariants> {
  /** Render the child (e.g. a Link) as the card. Use with `variant="interactive"`. */
  asChild?: boolean;
}

/** A bordered surface that groups related content. */
export function Card({ className, variant, padding, asChild = false, ...props }: CardProps) {
  const Comp = asChild ? Slot.Root : "div";
  return <Comp data-slot="card" className={cn(cardVariants({ variant, padding }), className)} {...props} />;
}

export function CardTitle({ className, as: As = "h3", ...props }: ComponentProps<"h3"> & { as?: "h2" | "h3" | "h4" }) {
  return <As data-slot="card-title" className={cn("text-h3 text-ink", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p data-slot="card-description" className={cn("text-small text-ink-2", className)} {...props} />;
}

export interface CardHeaderProps extends Omit<ComponentProps<"div">, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** InfoTip text shown next to the title. */
  info?: ReactNode;
  titleAs?: "h2" | "h3" | "h4";
}

export function CardHeader({ title, description, actions, info, titleAs, className, children, ...props }: CardHeaderProps) {
  return (
    <div data-slot="card-header" className={cn("mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2", className)} {...props}>
      {(title || description) && (
        <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
          {title && (
            <CardTitle as={titleAs} className="flex items-center gap-1.5">
              <span className="min-w-0">{title}</span>
              {info && <InfoTip label={typeof title === "string" ? `About ${title}` : undefined}>{info}</InfoTip>}
            </CardTitle>
          )}
          {description && <CardDescription>{description}</CardDescription>}
        </div>
      )}
      {children}
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-body" className={cn("grid min-w-0 gap-3", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4", className)}
      {...props}
    />
  );
}
