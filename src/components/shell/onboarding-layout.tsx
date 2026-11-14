import type { ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "../ui/cn";
import { ProgressBar } from "../ui/progress-bar";
import { Stepper } from "../ui/stepper";
import { BrandLogo } from "./brand-logo";

export interface OnboardingStep {
  id: string;
  label: string;
  description?: string;
}

export interface OnboardingLayoutProps {
  steps: OnboardingStep[];
  /** Index of the current step (0-based). */
  current: number;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Back / Continue buttons; sticks to the bottom on phones. */
  actions?: ReactNode;
  /** Side content on wide screens (e.g. a live price summary). */
  aside?: ReactNode;
  /** Top-right content, e.g. "Sign out". */
  topRight?: ReactNode;
  homeHref?: string;
}

/** Multi-step setup (teacher sign-up, choosing features). Stepper on desktop, compact progress on phones. */
export function OnboardingLayout({ steps, current, title, description, children, actions, aside, topRight, homeHref = "/" }: OnboardingLayoutProps) {
  const total = steps.length;
  const index = Math.min(Math.max(current, 0), Math.max(total - 1, 0));
  const step = steps[index];
  return (
    <div data-slot="onboarding-layout" className="flex min-h-dvh flex-col bg-bg">
      <header className="sticky top-0 z-(--z-sticky) flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-(--gutter) pt-[env(safe-area-inset-top,0px)] box-content">
        <NextLink href={homeHref} className="rounded-sm focus-visible:focus-ring" aria-label="Debrief home">
          <BrandLogo />
        </NextLink>
        {topRight}
      </header>

      <div className="mx-auto grid w-full max-w-[1080px] flex-1 gap-8 px-(--gutter) py-8 max-sm:gap-5 max-sm:py-5 md:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="max-md:hidden">
          <Stepper steps={steps} current={index} orientation="vertical" />
        </aside>
        <div className="grid gap-2 md:hidden">
          <div className="flex items-center justify-between text-small">
            <span className="font-semibold text-ink">{step?.label}</span>
            <span className="text-ink-3 tabular">
              Step {index + 1} of {total}
            </span>
          </div>
          <ProgressBar value={index + 1} max={total} label={`Step ${index + 1} of ${total}`} size="sm" />
        </div>

        <main id="main" className={cn("grid min-w-0 content-start gap-6", aside && "lg:grid-cols-[minmax(0,1fr)_300px]")}>
          <div className="grid min-w-0 content-start gap-6">
            <div className="grid gap-1.5">
              <h1 className="text-h1 max-sm:text-[1.5rem]">{title}</h1>
              {description && <div className="max-w-[65ch] text-ink-2">{description}</div>}
            </div>
            {children}
            {actions && (
              <div
                data-sticky-footer=""
                className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4 max-sm:sticky max-sm:bottom-0 max-sm:-mx-(--gutter) max-sm:bg-surface max-sm:px-(--gutter) max-sm:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-sm:pt-3 max-sm:[&>*]:flex-1">
                {actions}
              </div>
            )}
          </div>
          {aside && <aside className="min-w-0">{aside}</aside>}
        </main>
      </div>
    </div>
  );
}
