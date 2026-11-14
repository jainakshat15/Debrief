'use client';

import type { ReactNode } from 'react';
import { BarChart } from '@/components/ui/bar-chart';
import { DonutChart } from '@/components/ui/donut-chart';
import { LineChart } from '@/components/ui/line-chart';
import { formatCount, formatUsd } from '../format';

/**
 * Client wrappers around the design-system charts so Server Components can pass plain data (format functions
 * can't cross the server/client boundary).
 */

type Unit = 'count' | 'usd';
const fmt = (unit: Unit) => (v: number) => (unit === 'usd' ? formatUsd(v) : formatCount(Math.round(v)));

/** "2026-11-03" → "3 Nov" */
function shortDay(x: string | number): string {
  if (typeof x !== 'string') return String(x);
  const [, m, d] = x.split('-').map(Number);
  if (!m || !d) return x;
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`;
}

export function TrendChart({
  title,
  info,
  description,
  days,
  series,
  unit = 'count',
  area,
  height = 200,
}: {
  title: string;
  info?: ReactNode;
  description?: ReactNode;
  days: string[];
  series: { id: string; label: string; values: number[] }[];
  unit?: Unit;
  area?: boolean;
  height?: number;
}) {
  return (
    <LineChart
      title={title}
      info={info}
      description={description}
      height={height}
      area={area}
      yFormat={fmt(unit)}
      xFormat={shortDay}
      series={series.map((s) => ({
        id: s.id,
        label: s.label,
        points: days.map((d, i) => ({ x: d, y: s.values[i] ?? 0 })),
      }))}
    />
  );
}

export function SimpleBars({
  title,
  info,
  description,
  data,
  unit = 'count',
  horizontal = true,
  height,
}: {
  title: string;
  info?: ReactNode;
  description?: ReactNode;
  data: { label: string; value: number }[];
  unit?: Unit;
  horizontal?: boolean;
  height?: number;
}) {
  return (
    <BarChart
      title={title}
      info={info}
      description={description}
      data={data}
      horizontal={horizontal}
      valueFormat={fmt(unit)}
      height={height}
    />
  );
}

export function DailyBars({
  title,
  info,
  description,
  days,
  values,
  unit = 'count',
}: {
  title: string;
  info?: ReactNode;
  description?: ReactNode;
  days: string[];
  values: number[];
  unit?: Unit;
}) {
  return (
    <BarChart
      title={title}
      info={info}
      description={description}
      data={days.map((d, i) => ({ label: shortDay(d), value: values[i] ?? 0 }))}
      valueFormat={fmt(unit)}
      height={180}
    />
  );
}

export function ShareDonut({
  title,
  info,
  data,
  unit = 'count',
  centerCaption,
}: {
  title: string;
  info?: ReactNode;
  data: { label: string; value: number }[];
  unit?: Unit;
  centerCaption?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <DonutChart
      title={title}
      info={info}
      data={data}
      valueFormat={fmt(unit)}
      centerLabel={fmt(unit)(total)}
      centerCaption={centerCaption}
    />
  );
}
