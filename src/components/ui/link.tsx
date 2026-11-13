import type { ComponentProps } from "react";
import NextLink from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import { ExternalLink } from "lucide-react";
import { cn } from "./cn";

export const linkVariants = cva(
  "inline-flex items-center gap-1 rounded-xs font-medium underline-offset-4 transition-colors focus-visible:focus-ring",
  {
    variants: {
      variant: {
        default: "text-accent-ink hover:underline",
        muted: "text-ink-2 hover:text-ink hover:underline",
        /** Looks like surrounding text; underlined so it still reads as a link. */
        inherit: "text-inherit underline decoration-line-strong hover:decoration-current",
        /** No underline: for whole-card or nav links that are obviously clickable. */
        plain: "text-inherit no-underline",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface LinkProps extends ComponentProps<typeof NextLink>, VariantProps<typeof linkVariants> {
  /** Opens in a new tab with rel="noopener noreferrer" and an icon. Defaults to true for http(s) URLs to other sites. */
  external?: boolean;
  /** Hide the external icon (still announces the new tab to screen readers). */
  hideExternalIcon?: boolean;
}

function looksExternal(href: LinkProps["href"]): boolean {
  return typeof href === "string" && /^(https?:)?\/\//i.test(href);
}

/** Text link built on next/link (client-side navigation, prefetching). */
export function Link({ className, variant, external, hideExternalIcon, children, ...props }: LinkProps) {
  const isExternal = external ?? looksExternal(props.href);
  if (isExternal) {
    return (
      <NextLink
        data-slot="link"
        target="_blank"
        rel="noopener noreferrer"
        className={cn(linkVariants({ variant }), className)}
        {...props}
      >
        {children}
        {!hideExternalIcon && <ExternalLink aria-hidden className="size-3.5 shrink-0" />}
        <span className="sr-only"> (opens in new tab)</span>
      </NextLink>
    );
  }
  return (
    <NextLink data-slot="link" className={cn(linkVariants({ variant }), className)} {...props}>
      {children}
    </NextLink>
  );
}
