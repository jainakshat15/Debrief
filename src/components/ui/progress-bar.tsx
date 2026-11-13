import { useId, type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

const trackVariants = cva("relative w-full overflow-hidden rounded-full bg-surface-2", {
  variants: {
    size: { sm: "h-1.5", md: "h-2", lg: "h-3" },
  },
  defaultVariants: { size: "md" },
});

const FILL = {
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  neutral: "bg-ink-3",
} as const;

export interface ProgressBarProps extends VariantProps<typeof trackVariants> {
  /** Accessible label (shown above the bar unless `hideLabel`). */
  label: string;
  value: number | null;
  max?: number;
  tone?: keyof typeof FILL;
  /** Show the value text (default "x%"; pass `valueText` for custom). */
  showValue?: boolean;
  valueText?: ReactNode;
  hideLabel?: boolean;
  className?: string;
}

export function clampPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || max <= 0) return 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
}

/** Determinate (or indeterminate when value is null) progress. */
export function ProgressBar({
  label,
  value,
  max = 100,
  tone = "accent",
  size,
  showValue = false,
  valueText,
  hideLabel = false,
  className,
}: ProgressBarProps) {
  const id = useId();
  const pct = value === null ? null : clampPercent(value, max);
  const text = valueText ?? (pct === null ? "" : `${Math.round(pct)}%`);
  return (
    <div data-slot="progress-bar" className={cn("grid min-w-0 gap-1.5", className)}>
      {(!hideLabel || showValue) && (
        <div className="flex items-baseline justify-between gap-2 text-small">
          <span id={id} className={cn("min-w-0 truncate text-ink-2", hideLabel && "sr-only")}>
            {label}
          </span>
          {showValue && <span className="shrink-0 font-semibold text-ink tabular">{text}</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-labelledby={!hideLabel || showValue ? id : undefined}
        aria-label={hideLabel && !showValue ? label : undefined}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value === null ? undefined : Math.min(max, Math.max(0, value))}
        aria-valuetext={typeof text === "string" && text ? text : undefined}
        className={trackVariants({ size })}
      >
        {pct === null ? (
          <div className={cn("absolute inset-y-0 w-1/3 animate-[progress-indeterminate_1.2s_ease-in-out_infinite] rounded-full", FILL[tone])} />
        ) : (
          <div
            className={cn("h-full rounded-full transition-[width] duration-(--motion-slow) ease-standard", FILL[tone])}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      {pct === null && (
        <style href="ds-progress-indeterminate" precedence="default">
          {`@keyframes progress-indeterminate{0%{left:-33%}100%{left:100%}}`}
        </style>
      )}
    </div>
  );
}
