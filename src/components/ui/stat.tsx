import type { ComponentProps, ReactNode } from "react";
import NextLink from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "./cn";
import { InfoTip } from "./info-tip";
import type { Tone } from "./badge";

export interface StatDelta {
  /** Display value, e.g. "+12%" or "3 more". */
  value: ReactNode;
  direction: "up" | "down" | "flat";
  /** Which direction is good (default "up"). Decides the colour. */
  positiveIs?: "up" | "down";
  /** e.g. "vs last week". */
  label?: ReactNode;
}

const BORDER: Record<Tone, string> = {
  neutral: "border-l-line-strong",
  accent: "border-l-accent",
  success: "border-l-success",
  warning: "border-l-warning",
  danger: "border-l-danger",
  info: "border-l-info",
};
const ICON: Record<Tone, string> = {
  neutral: "text-ink-3",
  accent: "text-accent-ink",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
};

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  /** Small text after the value ("/ 58", "min"). */
  unit?: ReactNode;
  delta?: StatDelta;
  /** One line under the value ("2 items · oldest 1 d ago"). */
  hint?: ReactNode;
  /** InfoTip text: what is counted and what to do. */
  info?: ReactNode;
  /** Block content between the value and the hint (e.g. a ProgressBar). */
  footer?: ReactNode;
  /** Makes the whole tile a link. */
  href?: string;
  icon?: ReactNode;
  /** Adds a coloured left edge (like the dashboard tiles). */
  tone?: Tone;
  className?: string;
}

function DeltaView({ delta }: { delta: StatDelta }) {
  const good = delta.direction === "flat" ? null : delta.direction === (delta.positiveIs ?? "up");
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : ArrowRight;
  const word = delta.direction === "up" ? "Up" : delta.direction === "down" ? "Down" : "No change";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-small font-semibold",
        good === null ? "text-ink-3" : good ? "text-success" : "text-danger",
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      <span className="sr-only">{word} </span>
      {delta.value}
      {delta.label && <span className="ml-1 font-normal text-ink-3">{delta.label}</span>}
    </span>
  );
}

/** A KPI tile: label, big number, optional delta, hint, InfoTip and link. */
export function Stat({ label, value, unit, delta, hint, info, footer, href, icon, tone, className }: StatProps) {
  const classes = cn(
    "relative grid min-w-0 content-start gap-1.5 rounded-md border border-line bg-surface p-4 text-ink max-sm:px-3.5 max-sm:py-3",
    tone && cn("border-l-[3px]", BORDER[tone]),
    href && "transition-[border-color,box-shadow] duration-(--motion-fast) hover:shadow-sm has-[a:focus-visible]:focus-ring",
    className,
  );
  return (
    <div data-slot="stat" className={classes}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-small text-ink-2">
          {href ? (
            <NextLink href={href} className="min-w-0 outline-none after:absolute after:inset-0 after:rounded-md after:content-['']">
              {label}
            </NextLink>
          ) : (
            <span className="min-w-0">{label}</span>
          )}
          {/* InfoTip sits above the stretched link so it stays clickable */}
          {info && (
            <span className="relative z-(--z-raised) inline-flex">
              <InfoTip label={typeof label === "string" ? `About ${label}` : undefined}>{info}</InfoTip>
            </span>
          )}
        </span>
        {icon && <span className={cn("shrink-0 [&_svg]:size-[18px]", ICON[tone ?? "neutral"])}>{icon}</span>}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-display text-[1.6rem] leading-tight font-bold tracking-[-0.02em] tabular max-sm:text-[1.35rem]">
          {value}
          {unit && <small className="ml-1 font-sans text-small font-medium tracking-normal text-ink-3">{unit}</small>}
        </span>
        {delta && <DeltaView delta={delta} />}
      </div>
      {footer && <div className="min-w-0">{footer}</div>}
      {hint && <p className="text-small text-ink-3">{hint}</p>}
    </div>
  );
}

/** Responsive grid for Stat tiles: auto-fit on desktop, two-up on phones (odd last tile spans). */
export function StatGrid({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="stat-grid"
      className={cn(
        "grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5",
        "max-sm:grid-cols-2 max-sm:gap-2.5 max-sm:[&>:last-child:nth-child(odd)]:col-span-full",
        className,
      )}
      {...props}
    />
  );
}
