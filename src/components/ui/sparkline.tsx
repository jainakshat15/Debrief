import type { ComponentProps } from "react";
import { cn } from "./cn";
import { chartColor, defaultFormat, type ChartColor, type ValueFormat } from "./chart-utils";

export interface SparklineProps extends Omit<ComponentProps<"svg">, "values" | "children"> {
  values: readonly number[];
  /** What the line shows, e.g. "Attendance, last 8 classes". Used in the accessible summary. */
  label: string;
  tone?: ChartColor;
  /** Fill under the line. */
  area?: boolean;
  valueFormat?: ValueFormat;
  width?: number;
  height?: number;
}

/** Tiny inline trend line (KPI tiles, table cells). Announces first, last, min and max. */
export function Sparkline({
  values,
  label,
  tone = "accent",
  area = true,
  valueFormat = defaultFormat,
  width = 96,
  height = 28,
  className,
  ...props
}: SparklineProps) {
  const color = chartColor(tone);
  const n = values.length;
  const max = n ? Math.max(...values) : 0;
  const min = n ? Math.min(...values) : 0;
  const span = max - min || 1;
  const pad = 2;
  const pts = values.map((v, i) => {
    const x = n <= 1 ? width / 2 : pad + (i / (n - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const first = values[0];
  const last = values[n - 1];
  const summary =
    first === undefined || last === undefined
      ? `${label}: no data`
      : `${label}: from ${valueFormat(first)} to ${valueFormat(last)}, lowest ${valueFormat(min)}, highest ${valueFormat(max)}`;
  const end = pts[pts.length - 1];

  return (
    <svg
      data-slot="sparkline"
      role="img"
      aria-label={summary}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("inline-block shrink-0 overflow-visible align-middle", className)}
      {...props}
    >
      <title>{summary}</title>
      {area && n > 1 && (
        <polygon points={`${pad},${height} ${line} ${width - pad},${height}`} style={{ fill: color, opacity: 0.12 }} />
      )}
      {n > 1 && <polyline points={line} fill="none" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" style={{ stroke: color }} />}
      {end && <circle cx={end[0]} cy={end[1]} r={2.25} style={{ fill: color }} />}
    </svg>
  );
}
