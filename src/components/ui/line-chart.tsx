"use client";

import type { ReactNode } from "react";
import { cn } from "./cn";
import { ChartFrame } from "./chart-frame";
import { chartColor, defaultFormat, niceTicks, type ChartColor, type ValueFormat } from "./chart-utils";

export interface LinePoint {
  x: string | number;
  y: number | null;
}

export interface LineSeries {
  id: string;
  label: string;
  points: LinePoint[];
  color?: ChartColor;
}

export interface LineChartProps {
  title: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  hideTitle?: boolean;
  series: LineSeries[];
  yFormat?: ValueFormat;
  xFormat?: (x: string | number) => string;
  /** Plot height in px. */
  height?: number;
  /** Fill under a single series. */
  area?: boolean;
  /** Start the y axis at zero (default true). */
  zeroBased?: boolean;
  className?: string;
}

/** Dash patterns so series differ by more than colour. */
const DASHES = ["", "6 4", "2 3", "10 3 2 3"];

/** Line chart for trends over time. */
export function LineChart({
  title,
  description,
  info,
  actions,
  hideTitle,
  series,
  yFormat = defaultFormat,
  xFormat = (x) => String(x),
  height = 200,
  area = false,
  zeroBased = true,
  className,
}: LineChartProps) {
  const xs: (string | number)[] = [];
  for (const s of series) for (const p of s.points) if (!xs.includes(p.x)) xs.push(p.x);
  const ys = series.flatMap((s) => s.points.map((p) => p.y).filter((y): y is number => y !== null));
  const max = ys.length ? Math.max(...ys) : 1;
  const min = ys.length ? Math.min(...ys) : 0;
  const ticks = niceTicks(max, zeroBased ? Math.min(0, min) : min);
  const top = ticks[ticks.length - 1] ?? 1;
  const bottom = zeroBased ? (ticks[0] ?? 0) : Math.min(ticks[0] ?? 0, min);
  const range = top - bottom || 1;
  const xPct = (i: number) => (xs.length <= 1 ? 50 : (i / (xs.length - 1)) * 100);
  const yPct = (y: number) => ((y - bottom) / range) * 100;
  const labelEvery = Math.max(1, Math.ceil(xs.length / 6));
  // Evenly spaced x labels; the last point always gets a label (replacing the previous one if they'd collide).
  const labelled = new Set<number>();
  for (let i = 0; i < xs.length; i += labelEvery) labelled.add(i);
  const lastIndex = xs.length - 1;
  if (lastIndex > 0 && !labelled.has(lastIndex)) {
    const prev = lastIndex - (lastIndex % labelEvery);
    if (lastIndex - prev < labelEvery && prev !== 0) labelled.delete(prev);
    labelled.add(lastIndex);
  }

  const table = {
    columns: ["", ...series.map((s) => s.label)],
    rows: xs.map((x) => [xFormat(x), ...series.map((s) => {
      const p = s.points.find((pt) => pt.x === x);
      return p && p.y !== null ? yFormat(p.y) : "–";
    })]),
  };

  const summary = `${typeof title === "string" ? `${title}: ` : ""}${series
    .map((s) => {
      const valid = s.points.filter((p): p is { x: string | number; y: number } => p.y !== null);
      const first = valid[0];
      const last = valid[valid.length - 1];
      return first && last ? `${s.label} from ${yFormat(first.y)} (${xFormat(first.x)}) to ${yFormat(last.y)} (${xFormat(last.x)})` : `${s.label} no data`;
    })
    .join("; ")}`;

  return (
    <ChartFrame title={title} description={description} info={info} actions={actions} hideTitle={hideTitle} table={table} className={className}>
      <div data-slot="line-chart" className="grid gap-3">
        <div role="img" aria-label={summary} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <div aria-hidden className="relative w-8 text-right text-caption text-ink-3 tabular" style={{ height }}>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${yPct(t)}%` }}>
                {yFormat(t)}
              </span>
            ))}
          </div>
          <div className="relative" style={{ height }}>
            {ticks.map((t) => (
              <div key={t} aria-hidden className={cn("absolute right-0 left-0 border-t", t === 0 ? "border-line-strong" : "border-dashed border-line")} style={{ bottom: `${yPct(t)}%` }} />
            ))}
            <svg aria-hidden className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
              {series.map((s, si) => {
                const color = chartColor(s.color, si);
                const segments: string[][] = [[]];
                xs.forEach((x, i) => {
                  const p = s.points.find((pt) => pt.x === x);
                  if (!p || p.y === null) {
                    if ((segments[segments.length - 1] ?? []).length) segments.push([]);
                    return;
                  }
                  segments[segments.length - 1]?.push(`${xPct(i)},${100 - yPct(p.y)}`);
                });
                return (
                  <g key={s.id}>
                    {area &&
                      series.length === 1 &&
                      segments.filter((seg) => seg.length > 1).map((seg, k) => {
                        const firstX = seg[0]?.split(",")[0] ?? "0";
                        const lastX = seg[seg.length - 1]?.split(",")[0] ?? "100";
                        const base = 100 - yPct(Math.max(bottom, 0));
                        return <polygon key={`a${k}`} points={`${firstX},${base} ${seg.join(" ")} ${lastX},${base}`} style={{ fill: color, opacity: 0.12 }} />;
                      })}
                    {segments
                      .filter((seg) => seg.length > 0)
                      .map((seg, k) => (
                        <polyline
                          key={k}
                          points={seg.join(" ")}
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          strokeWidth={2}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          strokeDasharray={DASHES[si % DASHES.length] || undefined}
                          style={{ stroke: color }}
                        />
                      ))}
                  </g>
                );
              })}
            </svg>
            {series.map((s, si) =>
              xs.map((x, i) => {
                const p = s.points.find((pt) => pt.x === x);
                if (!p || p.y === null) return null;
                return (
                  <span
                    key={`${s.id}-${i}`}
                    title={`${s.label} · ${xFormat(x)}: ${yFormat(p.y)}`}
                    className="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-surface"
                    style={{ left: `${xPct(i)}%`, bottom: `${yPct(p.y)}%`, background: chartColor(s.color, si) }}
                  />
                );
              }),
            )}
          </div>
          <div aria-hidden />
          <div aria-hidden className="relative h-5">
            {xs.map((x, i) =>
              labelled.has(i) ? (
                <span
                  key={String(x)}
                  className={cn(
                    "absolute top-1 text-caption whitespace-nowrap text-ink-3",
                    i === 0 ? "" : i === xs.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
                  )}
                  style={{ left: `${xPct(i)}%` }}
                >
                  {xFormat(x)}
                </span>
              ) : null,
            )}
          </div>
        </div>
        {series.length > 1 && (
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-small text-ink-2">
            {series.map((s, si) => (
              <li key={s.id} className="inline-flex items-center gap-1.5">
                <svg aria-hidden width="20" height="8" viewBox="0 0 20 8">
                  <line x1="1" y1="4" x2="19" y2="4" strokeWidth="2" strokeLinecap="round" strokeDasharray={DASHES[si % DASHES.length] || undefined} style={{ stroke: chartColor(s.color, si) }} />
                </svg>
                {s.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </ChartFrame>
  );
}
