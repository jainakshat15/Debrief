import type { ReactNode } from "react";
import NextLink from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Small uppercase line above the title (date, section). */
  eyebrow?: ReactNode;
  /** Buttons on the right; wrap under the title on phones. */
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
  /** InfoTip next to the title. */
  info?: ReactNode;
  /** Extra line under the description (badges, counts). */
  meta?: ReactNode;
  className?: string;
}

/** The page's title row (the only <h1> on the page). */
export function PageHeader({ title, description, eyebrow, actions, backHref, backLabel = "Back", info, meta, className }: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cn("grid min-w-0 gap-3", className)}>
      {backHref && (
        <NextLink
          href={backHref}
          className="inline-flex w-fit items-center gap-1.5 rounded-xs text-small font-semibold text-ink-2 hover:text-ink focus-visible:focus-ring max-md:min-h-10"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {backLabel}
        </NextLink>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="grid min-w-0 flex-[1_1_320px] gap-1.5 max-sm:basis-full">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="flex flex-wrap items-center gap-x-2 font-display text-h1 text-ink max-sm:text-[1.6rem] max-sm:leading-[1.15]">
            <span className="min-w-0">{title}</span>
            {info && <InfoTip label={typeof title === "string" ? `About ${title}` : undefined}>{info}</InfoTip>}
          </h1>
          {description && <p className="max-w-[70ch] text-ink-2">{description}</p>}
          {meta && <div className="flex flex-wrap items-center gap-2 pt-0.5">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-[1_1_auto]">{actions}</div>}
      </div>
    </header>
  );
}
