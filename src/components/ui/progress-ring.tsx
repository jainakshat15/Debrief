import type { ReactNode } from "react";
import { cn } from "./cn";
import { clampPercent } from "./progress-bar";

const STROKE = {
  accent: "stroke-accent",
  success: "stroke-success",
  warning: "stroke-warning",
  danger: "stroke-danger",
  info: "stroke-info",
} as const;

export interface ProgressRingProps {
  label: string;
  value: number;
  max?: number;
  /** Diameter in px. */
  size?: number;
  /** Stroke width in px. */
  thickness?: number;
  tone?: keyof typeof STROKE;
  /** Centre content; defaults to the percentage. Pass null for none. */
  children?: ReactNode;
  className?: string;
}

/** Circular progress (scores, completion). */
export function ProgressRing({ label, value, max = 100, size = 56, thickness = 6, tone = "accent", children, className }: ProgressRingProps) {
  const pct = clampPercent(value, max);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const centre = children === undefined ? `${Math.round(pct)}%` : children;
  return (
    <div
      data-slot="progress-ring"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={`${Math.round(pct)}%`}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={thickness} className="stroke-surface-2" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          className={cn("transition-[stroke-dashoffset] duration-(--motion-slow) ease-standard", STROKE[tone])}
        />
      </svg>
      {centre !== null && (
        <span aria-hidden className="absolute inset-0 grid place-items-center text-small font-bold tabular" style={{ fontSize: Math.max(10, size * 0.22) }}>
          {centre}
        </span>
      )}
    </div>
  );
}
