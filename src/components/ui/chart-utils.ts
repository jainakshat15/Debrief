/** Shared helpers for the SVG chart primitives. */

export type ChartColor = "data-1" | "data-2" | "data-3" | "data-4" | "data-5" | "data-6" | "accent" | "success" | "warning" | "danger" | "info" | "neutral";

export const CHART_PALETTE: readonly ChartColor[] = ["data-1", "data-2", "data-3", "data-4", "data-5", "data-6"];

/** CSS colour value for a chart colour token. */
export function chartColor(color: ChartColor | undefined, index = 0): string {
  const c = color ?? CHART_PALETTE[index % CHART_PALETTE.length] ?? "data-1";
  return c === "neutral" ? "var(--ink-3)" : `var(--${c})`;
}

export type ValueFormat = (value: number) => string;

export const defaultFormat: ValueFormat = (v) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(v);

/** "Nice" axis ticks from 0 (or min) up to at least `max`. */
export function niceTicks(max: number, min = 0, count = 4): number[] {
  const lo = Math.min(0, min);
  const top = max > lo ? max : lo + 1;
  const span = top - lo;
  const rough = span / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 2.5, 5, 10];
  const step = (steps.find((s) => s * pow >= rough) ?? 10) * pow;
  const start = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v < top + step * 0.999 || ticks.length < 2; v += step) {
    ticks.push(Number(v.toFixed(10)));
    if (ticks.length > 12) break;
  }
  return ticks;
}

export interface ChartTable {
  columns: string[];
  rows: (string | number)[][];
}
