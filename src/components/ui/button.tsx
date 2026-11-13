import type { ComponentProps, ReactNode } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { Spinner } from "./spinner";

export const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-sm border font-semibold",
    "transition-[background-color,border-color,color,box-shadow] duration-(--motion-fast) ease-standard",
    "focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        primary: "border-accent bg-accent text-accent-contrast hover:border-accent-hover hover:bg-accent-hover",
        secondary: "border-line-strong bg-surface text-ink hover:bg-surface-2",
        outline: "border-accent bg-transparent text-accent-ink hover:bg-accent-soft",
        ghost: "border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
        danger: "border-danger bg-danger text-danger-contrast hover:brightness-95",
        "danger-ghost": "border-transparent bg-transparent text-danger hover:bg-danger-soft",
        link: "h-auto border-transparent bg-transparent p-0 text-accent-ink underline-offset-4 hover:underline max-md:min-h-0",
      },
      size: {
        sm: "h-(--control-h-sm) px-2.5 text-small",
        md: "h-(--control-h) px-3.5 text-[0.875rem]",
        lg: "h-(--control-h-lg) px-5 text-body",
      },
      fullWidth: { true: "w-full" },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0" }],
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  /** Render the child element (e.g. a Link) with button styling. */
  asChild?: boolean;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
  /** Text announced/shown while loading (defaults to the children). */
  loadingText?: ReactNode;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
}

/** The action button. Say exactly what happens: "Schedule class", not "Submit". */
export function Button({
  className,
  variant,
  size,
  fullWidth,
  asChild = false,
  loading = false,
  loadingText,
  iconLeft,
  iconRight,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size, fullWidth }), className);
  if (asChild) {
    return (
      <Slot.Root data-slot="button" className={classes} aria-disabled={disabled || loading || undefined} {...props}>
        {iconLeft}
        <Slot.Slottable>{children}</Slot.Slottable>
        {iconRight}
      </Slot.Root>
    );
  }
  return (
    <button
      data-slot="button"
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner size="sm" label={null} /> : iconLeft}
      {loading && loadingText ? loadingText : children}
      {!loading && iconRight}
    </button>
  );
}
