import type { ComponentProps } from "react";
import NextLink from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "./cn";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps extends Omit<ComponentProps<"nav">, "children"> {
  items: BreadcrumbItem[];
}

/**
 * Where this page sits. The last item is the current page. On phones only the parent and the current
 * page show (the middle collapses to "…").
 */
export function Breadcrumbs({ items, className, ...props }: BreadcrumbsProps) {
  const last = items.length - 1;
  return (
    <nav data-slot="breadcrumbs" aria-label="Breadcrumb" className={cn("min-w-0", className)} {...props}>
      <ol className="flex min-w-0 flex-wrap items-center gap-1 text-small text-ink-3">
        {items.map((item, i) => {
          const current = i === last;
          // On phones hide everything except the first, the parent and the current page.
          const hideOnPhone = items.length > 3 && i > 0 && i < last - 1;
          return (
            <li key={`${item.label}-${i}`} className={cn("flex min-w-0 items-center gap-1", hideOnPhone && "max-sm:hidden")}>
              {i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-ink-3" />}
              {i === last - 1 && items.length > 3 && (
                <span aria-hidden className="sm:hidden">
                  …
                  <ChevronRight className="ml-1 inline size-3.5 text-ink-3" />
                </span>
              )}
              {current || !item.href ? (
                <span aria-current={current ? "page" : undefined} className={cn("truncate", current && "font-semibold text-ink-2")}>
                  {item.label}
                </span>
              ) : (
                <NextLink href={item.href} className="truncate rounded-xs hover:text-ink hover:underline underline-offset-4 focus-visible:focus-ring">
                  {item.label}
                </NextLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
