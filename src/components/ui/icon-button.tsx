"use client";

import type { ComponentProps, ReactNode } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";

export const iconButtonVariants = cva(
  [
    "relative inline-grid shrink-0 place-items-center rounded-sm border transition-colors duration-(--motion-fast)",
    "focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-[18px]",
  ],
  {
    variants: {
      variant: {
        ghost: "border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
        secondary: "border-line-strong bg-surface text-ink hover:bg-surface-2",
        primary: "border-accent bg-accent text-accent-contrast hover:bg-accent-hover",
        danger: "border-transparent bg-transparent text-danger hover:bg-danger-soft",
      },
      size: {
        sm: "size-(--control-h-sm)",
        md: "size-(--control-h)",
        lg: "size-(--control-h-lg)",
      },
    },
    defaultVariants: { variant: "ghost", size: "md" },
  },
);

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children">, VariantProps<typeof iconButtonVariants> {
  /** Required accessible name; also shown as a tooltip unless `tooltip={false}`. */
  label: string;
  icon: ReactNode;
  tooltip?: boolean;
  loading?: boolean;
  asChild?: boolean;
  /** With `asChild`: the element to render (e.g. an empty `<Link href>`); the icon is placed inside it. */
  children?: ReactNode;
}

/** A square icon-only button. `label` is required so it always has an accessible name. */
export function IconButton({
  label,
  icon,
  tooltip = true,
  loading = false,
  variant,
  size,
  className,
  disabled,
  asChild,
  children,
  type,
  ...props
}: IconButtonProps) {
  const classes = cn(iconButtonVariants({ variant, size }), className);
  const inner = loading ? <Spinner size="sm" label={null} /> : icon;
  const button = asChild ? (
    <Slot.Root data-slot="icon-button" aria-label={label} className={classes} {...props}>
      {icon}
      <Slot.Slottable>{children}</Slot.Slottable>
    </Slot.Root>
  ) : (
    <button
      data-slot="icon-button"
      type={type ?? "button"}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={classes}
      {...props}
    >
      {inner}
    </button>
  );
  if (!tooltip) return button;
  return <Tooltip content={label}>{button}</Tooltip>;
}
