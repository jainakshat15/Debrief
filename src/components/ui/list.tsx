import type { ComponentProps, ReactNode } from "react";
import NextLink from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import { ChevronRight } from "lucide-react";
import { cn } from "./cn";

const listVariants = cva("m-0 grid min-w-0 list-none p-0", {
  variants: {
    variant: {
      /** Rows separated by lines, no outer frame (inside a Card). */
      divided: "[&>li+li]:border-t [&>li+li]:border-line",
      /** Framed, rows separated by lines, with inner padding. */
      inset: "overflow-hidden rounded-md border border-line bg-surface [&>li+li]:border-t [&>li+li]:border-line [&>li>[data-slot=list-item-row]]:px-4",
      /** Each row is its own card. */
      card: "gap-2 [&>li]:rounded-md [&>li]:border [&>li]:border-line [&>li]:bg-surface [&>li>[data-slot=list-item-row]]:px-4",
      /** No separators. */
      plain: "",
    },
  },
  defaultVariants: { variant: "divided" },
});

export interface ListProps extends ComponentProps<"ul">, VariantProps<typeof listVariants> {}

/** A vertical list of rows (people, classes, messages). Use DataTable when people compare columns. */
export function List({ className, variant, ...props }: ListProps) {
  return <ul data-slot="list" role="list" className={cn(listVariants({ variant }), className)} {...props} />;
}

export interface ListItemProps extends Omit<ComponentProps<"li">, "title" | "onClick"> {
  title: ReactNode;
  description?: ReactNode;
  /** Avatar or icon at the start. */
  leading?: ReactNode;
  /** Badges or actions at the end. On phones they drop under the text. */
  trailing?: ReactNode;
  /** Small text under the description (time, counts). */
  meta?: ReactNode;
  /** Makes the whole row a link. Do not put other links/buttons in `trailing` then. */
  href?: string;
  /** Makes the whole row a button. */
  onClick?: () => void;
  selected?: boolean;
  /** Show a chevron for link/button rows (default true for href). */
  chevron?: boolean;
}

/** One row of a List. */
export function ListItem({
  title,
  description,
  leading,
  trailing,
  meta,
  href,
  onClick,
  selected = false,
  chevron,
  className,
  ...props
}: ListItemProps) {
  const interactive = Boolean(href || onClick);
  const showChevron = chevron ?? Boolean(href);
  const rowClass = cn(
    "flex min-w-0 items-center gap-3 py-2.75 max-sm:flex-wrap",
    interactive && "w-full rounded-sm text-left transition-colors hover:bg-surface-2 focus-visible:focus-ring-inset",
    selected && "bg-accent-soft hover:bg-accent-soft",
  );
  const content = (
    <>
      {leading && <span className="flex shrink-0 items-center self-start pt-0.5">{leading}</span>}
      <span className="grid min-w-0 flex-1 basis-[180px] gap-0.5">
        <span className="truncate font-semibold text-ink">{title}</span>
        {description && <span className="text-small text-ink-2 [overflow-wrap:anywhere]">{description}</span>}
        {meta && <span className="text-caption text-ink-3">{meta}</span>}
      </span>
      {trailing && <span className="flex shrink-0 flex-wrap items-center gap-2 max-sm:ms-auto">{trailing}</span>}
      {interactive && showChevron && <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />}
    </>
  );

  return (
    <li data-slot="list-item" aria-current={selected && href ? "page" : undefined} className={cn("min-w-0", className)} {...props}>
      {href ? (
        <NextLink data-slot="list-item-row" href={href} className={cn(rowClass, "px-2 text-ink no-underline")}>
          {content}
        </NextLink>
      ) : onClick ? (
        <button data-slot="list-item-row" type="button" onClick={onClick} aria-pressed={selected || undefined} className={cn(rowClass, "px-2")}>
          {content}
        </button>
      ) : (
        <div data-slot="list-item-row" className={rowClass}>
          {content}
        </div>
      )}
    </li>
  );
}
