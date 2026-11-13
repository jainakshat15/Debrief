"use client";

import type { ReactNode } from "react";
import { ChartFrame } from "./chart-frame";
import { chartColor, defaultFormat, type ChartColor, type ValueFormat } from "./chart-utils";

export interface DonutDatum {
  label: string;
  value: number;
  color?: ChartColor;
}

export interface DonutChartProps {
  title: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  hideTitle?: boolean;
  data: DonutDatum[];
  /** Big text in the middle (defaults to the total). */
  centerLabel?: ReactNode;
  /** Small text under the centre label. */
  centerCaption?: ReactNode;
  valueFormat?: ValueFormat;
  /** Diameter in px. */
  size?: number;
  className?: string;
}

const RADIUS = 15.9155; // circumference = 100
const STROKE = 5;

/** Share of a whole. The legend prints each label, value and percentage. */
export function DonutChart({
  title,
  description,
  info,
  actions,
  hideTitle,
  data,
  centerLabel,
  centerCaption,
  valueFormat = defaultFormat,
  size = 160,
  className,
}: DonutChartProps) {
  const total = data.reduce((sum, d) => sum + Math.max(0, d.value), 0);
  const pct = (v: number) => (total > 0 ? (Math.max(0, v) / total) * 100 : 0);
  const pctText = (v: number) => `${Math.round(pct(v))}%`;
  const gap = data.filter((d) => d.value > 0).length > 1 ? 0.6 : 0;

  const arcs = data.map((d, i) => {
    const length = pct(d.value);
    const offset = data.slice(0, i).reduce((sum, prev) => sum + pct(prev.value), 0);
    return { key: d.label, color: chartColor(d.color, i), dash: Math.max(0, length - gap), offset };
  });

  const table = { columns: ["", "Value", "Share"], rows: data.map((d) => [d.label, valueFormat(d.value), pctText(d.value)]) };
  const summary = `${typeof title === "string" ? `${title}: ` : ""}${data.map((d) => `${d.label} ${valueFormat(d.value)} (${pctText(d.value)})`).join(", ")}`;

  return (
    <ChartFrame title={title} description={description} info={info} actions={actions} hideTitle={hideTitle} table={table} className={className}>
      <div data-slot="donut-chart" className="flex flex-wrap items-center gap-6 max-sm:justify-center">
        <div role="img" aria-label={summary} className="relative shrink-0" style={{ width: size, height: size }}>
          <svg aria-hidden viewBox="0 0 42 42" className="size-full -rotate-90">
            <circle cx="21" cy="21" r={RADIUS} fill="none" strokeWidth={STROKE} style={{ stroke: "var(--surface-2)" }} />
            {arcs.map((a) =>
              a.dash > 0 ? (
                <circle
                  key={a.key}
                  cx="21"
                  cy="21"
                  r={RADIUS}
                  fill="none"
                  strokeWidth={STROKE}
                  strokeDasharray={`${a.dash} ${100 - a.dash}`}
                  strokeDashoffset={-a.offset}
                  style={{ stroke: a.color }}
                />
              ) : null,
            )}
          </svg>
          <div aria-hidden className="absolute inset-0 grid place-content-center text-center">
            <span className="font-display text-h2 font-bold tabular">{centerLabel ?? valueFormat(total)}</span>
            {centerCaption && <span className="text-caption text-ink-3">{centerCaption}</span>}
          </div>
        </div>
        <ul className="m-0 grid min-w-40 flex-1 list-none gap-1.5 p-0 text-small">
          {data.map((d, i) => (
            <li key={d.label} className="flex items-center gap-2">
              <i aria-hidden className="block size-2.5 shrink-0 rounded-xs" style={{ background: chartColor(d.color, i) }} />
              <span className="min-w-0 flex-1 truncate text-ink-2">{d.label}</span>
              <span className="font-semibold tabular text-ink">{valueFormat(d.value)}</span>
              <span className="w-10 text-right text-ink-3 tabular">{pctText(d.value)}</span>
            </li>
          ))}
        </ul>
      </div>
    </ChartFrame>
  );
}
