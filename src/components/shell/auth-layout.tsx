import type { ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "../ui/cn";
import { BrandStyle } from "../ui/theme/brand-style";
import type { BrandPreset } from "../ui/theme/brand-presets";
import { BrandLogo } from "./brand-logo";

export interface AuthLayoutProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Under the card, e.g. "New here? Create an account". */
  footer?: ReactNode;
  /** An institute's name/logo shown above the title on invite pages. */
  orgName?: string;
  brand?: BrandPreset | null;
  brandColor?: string | null;
  homeHref?: string;
  /** Card width. */
  size?: "sm" | "md";
}

/** Centered card for sign in, sign up, invites, verification and password reset. Server-safe. */
export function AuthLayout({ title, description, children, footer, orgName, brand, brandColor, homeHref = "/", size = "sm" }: AuthLayoutProps) {
  return (
    <div data-slot="auth-layout" className="relative flex min-h-dvh flex-col items-center bg-bg px-4 py-10 max-sm:py-6">
      <BrandStyle brand={brand} color={brandColor} />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,var(--accent-soft),transparent)]"
      />
      <header className="relative mb-8 max-sm:mb-6">
        <NextLink href={homeHref} className="rounded-sm focus-visible:focus-ring" aria-label="Debrief home">
          <BrandLogo className="text-[1.35rem]" />
        </NextLink>
      </header>
      <main
        id="main"
        className={cn(
          "relative w-full rounded-lg border border-line bg-surface p-8 shadow-sm max-sm:rounded-md max-sm:p-5",
          size === "sm" ? "max-w-[420px]" : "max-w-[560px]",
        )}
      >
        <div className="mb-6 grid gap-1.5 text-center">
          {orgName && <p className="eyebrow">{orgName}</p>}
          <h1 className="text-h1 max-sm:text-[1.5rem]">{title}</h1>
          {description && <div className="text-ink-2">{description}</div>}
        </div>
        {children}
      </main>
      {footer && <div className="relative mt-6 text-center text-small text-ink-2">{footer}</div>}
    </div>
  );
}
