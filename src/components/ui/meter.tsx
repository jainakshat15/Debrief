import { useId, type ReactNode } from "react";
import { cn } from "./cn";
import { clampPercent } from "./progress-bar";

export interface MeterProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  /** Below `low` is the low range, above `high` the high range. */
  low?: number;
  high?: number;
  /** Where the good value is: "high" (default; e.g. attendance) or "low" (e.g. late submissions). */
  optimum?: "high" | "low";
  valueText?: ReactNode;
  hideLabel?: boolean;
  size?: "sm" | "md";
  className?: string;
}

type Band = "good" | "ok" | "bad";

export function meterBand(value: number, { low, high, optimum = "high" }: Pick<MeterProps, "low" | "high" | "optimum">): Band {
  const isLow = low !== undefined && value < low;
  const isHigh = high !== undefined && value > high;
  if (optimum === "high") return isLow ? "bad" : isHigh || high === undefined ? "good" : "ok";
  return isHigh ? "bad" : isLow || low === undefined ? "good" : "ok";
}

const FILL: Record<Band, string> = { good: "bg-success", ok: "bg-warning", bad: "bg-danger" };
const WORD: Record<Band, string> = { good: "Good", ok: "Fair", bad: "Low" };

/** A scalar within a known range (attendance, score), coloured by band with a text label. */
export function Meter({
  label,
  value,
  min = 0,
  max = 100,
  low,
  high,
  optimum = "high",
  valueText,
  hideLabel = false,
  size = "md",
  className,
}: MeterProps) {
  const id = useId();
  const band = meterBand(value, { low, high, optimum });
  const pct = clampPercent(value - min, max - min);
  const text = valueText ?? `${Math.round(pct)}%`;
  const word = optimum === "low" && band === "bad" ? "High" : WORD[band];
  return (
    <div data-slot="meter" data-band={band} className={cn("grid min-w-0 gap-1.5", className)}>
      <div className={cn("flex items-baseline justify-between gap-2 text-small", hideLabel && "sr-only")}>
        <span id={id} className="min-w-0 truncate text-ink-2">
          {label}
        </span>
        <span className="shrink-0 font-semibold tabular">{text}</span>
      </div>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${typeof text === "string" ? text : Math.round(pct) + "%"} (${word.toLowerCase()})`}
        className={cn("relative w-full overflow-hidden rounded-full bg-surface-2", size === "sm" ? "h-1.5" : "h-2")}
      >
        <div className={cn("h-full rounded-full", FILL[band])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
