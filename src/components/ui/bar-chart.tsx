"use client";

import type { ReactNode } from "react";
import { cn } from "./cn";
import { ChartFrame } from "./chart-frame";
import { chartColor, defaultFormat, niceTicks, type ChartColor, type ValueFormat } from "./chart-utils";

export interface BarDatum {
  label: string;
  value: number;
  color?: ChartColor;
}

export interface BarSeries {
  id: string;
  label: string;
  /** One value per category, in the same order as `categories`. */
  values: number[];
  color?: ChartColor;
}

export interface BarChartProps {
  title: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  hideTitle?: boolean;
  /** Single series. */
  data?: BarDatum[];
  /** Grouped bars: categories along the axis and one bar per series. */
  categories?: string[];
  series?: BarSeries[];
  /** Bars grow sideways with labels on the left (best for long labels and phones). */
  horizontal?: boolean;
  valueFormat?: ValueFormat;
  /** Plot height in px (vertical bars). */
  height?: number;
  className?: string;
}

interface Group {
  label: string;
  bars: { key: string; seriesLabel?: string; value: number; color: string }[];
}

function toGroups(props: BarChartProps): { groups: Group[]; legend: { label: string; color: string }[] } {
  if (props.series && props.categories) {
    const series = props.series;
    return {
      groups: props.categories.map((label, ci) => ({
        label,
        bars: series.map((s, si) => ({ key: s.id, seriesLabel: s.label, value: s.values[ci] ?? 0, color: chartColor(s.color, si) })),
      })),
      legend: series.map((s, si) => ({ label: s.label, color: chartColor(s.color, si) })),
    };
  }
  return {
    groups: (props.data ?? []).map((d) => ({ label: d.label, bars: [{ key: d.label, value: d.value, color: chartColor(d.color ?? "data-1") }] })),
    legend: [],
  };
}

/** Bar chart (single or grouped series). Values are always printed or in the table, never colour only. */
export function BarChart(props: BarChartProps) {
  const { title, description, info, actions, hideTitle, horizontal = false, valueFormat = defaultFormat, height = 200, className } = props;
  const { groups, legend } = toGroups(props);
  const values = groups.flatMap((g) => g.bars.map((b) => b.value));
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const ticks = niceTicks(max, min);
  const top = ticks[ticks.length - 1] ?? 1;
  const bottom = ticks[0] ?? 0;
  const range = top - bottom || 1;
  const pct = (v: number) => ((v - bottom) / range) * 100;
  const zero = pct(0);
  const multi = legend.length > 0;

  const table = multi
    ? { columns: ["", ...legend.map((l) => l.label)], rows: groups.map((g) => [g.label, ...g.bars.map((b) => valueFormat(b.value))]) }
    : { columns: ["", "Value"], rows: groups.map((g) => [g.label, valueFormat(g.bars[0]?.value ?? 0)]) };

  const summary = `${typeof title === "string" ? `${title}: ` : ""}${groups
    .slice(0, 12)
    .map((g) => `${g.label} ${g.bars.map((b) => `${b.seriesLabel ? `${b.seriesLabel} ` : ""}${valueFormat(b.value)}`).join(", ")}`)
    .join("; ")}`;

  const legendNode = multi && (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-small text-ink-2">
      {legend.map((l) => (
        <li key={l.label} className="inline-flex items-center gap-1.5">
          <i aria-hidden className="block size-2.5 rounded-xs" style={{ background: l.color }} />
          {l.label}
        </li>
      ))}
    </ul>
  );

  return (
    <ChartFrame title={title} description={description} info={info} actions={actions} hideTitle={hideTitle} table={table} className={className}>
      <div data-slot="bar-chart" className="grid gap-3">
        {horizontal ? (
          <div role="img" aria-label={summary} className="grid gap-2">
            {groups.map((g) => (
              <div key={g.label} className="grid grid-cols-[minmax(64px,30%)_minmax(0,1fr)] items-center gap-3 max-sm:grid-cols-1 max-sm:gap-1">
                <span className="truncate text-small text-ink-2" title={g.label}>
                  {g.label}
                </span>
                <div className="grid gap-1">
                  {g.bars.map((b) => (
                    <div key={b.key} className="flex items-center gap-2">
                      <div className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(0, pct(b.value) - zero)}%`, background: b.color }} />
                      </div>
                      <span className="w-14 shrink-0 text-right text-small tabular text-ink">{valueFormat(b.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div role="img" aria-label={summary} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
            <div aria-hidden className="relative w-8 text-right text-caption text-ink-3 tabular" style={{ height }}>
              {ticks.map((t) => (
                <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${pct(t)}%` }}>
                  {valueFormat(t)}
                </span>
              ))}
            </div>
            <div className="relative" style={{ height }}>
              {ticks.map((t) => (
                <div key={t} aria-hidden className={cn("absolute right-0 left-0 border-t", t === 0 ? "border-line-strong" : "border-line border-dashed")} style={{ bottom: `${pct(t)}%` }} />
              ))}
              <div className="absolute inset-0 flex items-stretch gap-[4%] px-[2%]">
                {groups.map((g) => (
                  <div key={g.label} className="relative flex min-w-0 flex-1 items-stretch justify-center gap-[6%]">
                    {g.bars.map((b) => {
                      const h = Math.abs(pct(b.value) - zero);
                      const positive = b.value >= 0;
                      return (
                        <div key={b.key} className="relative min-w-0 flex-1 max-w-12" title={`${g.label}${b.seriesLabel ? ` · ${b.seriesLabel}` : ""}: ${valueFormat(b.value)}`}>
                          <div
                            className={cn("absolute right-0 left-0", positive ? "rounded-t-xs" : "rounded-b-xs")}
                            style={{ background: b.color, height: `${h}%`, ...(positive ? { bottom: `${zero}%` } : { top: `${100 - zero}%` }) }}
                          />
                          {!multi && groups.length <= 12 && (
                            <span
                              aria-hidden
                              className="absolute right-0 left-0 text-center text-caption font-semibold text-ink-2 tabular max-sm:hidden"
                              style={{ bottom: `calc(${zero + (positive ? h : 0)}% + 2px)` }}
                            >
                              {valueFormat(b.value)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            <div aria-hidden />
            <div aria-hidden className="flex gap-[4%] px-[2%] pt-1.5">
              {groups.map((g) => (
                <span key={g.label} className="min-w-0 flex-1 truncate text-center text-caption text-ink-3" title={g.label}>
                  {g.label}
                </span>
              ))}
            </div>
          </div>
        )}
        {legendNode}
      </div>
    </ChartFrame>
  );
}
