import { MICRO_USD } from './constants';

/** Display helpers for the admin console (isomorphic, en-IN number grouping). */

const count = new Intl.NumberFormat('en-IN');
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export function formatCount(n: number): string {
  return count.format(n);
}

export function formatCompact(n: number): string {
  return Math.abs(n) < 10_000 ? count.format(n) : compact.format(n);
}

/** Micro-USD → "$12.34" (small amounts keep more precision: "$0.0042"). */
export function formatUsd(microUsd: number): string {
  const usd = microUsd / MICRO_USD;
  const digits = usd !== 0 && Math.abs(usd) < 0.1 ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(usd);
}

/** USD per 1M tokens from a per-token price string/number ("0.000003" → "$3.00"). */
export function formatPerMillion(perToken: number | null): string {
  if (perToken === null || !Number.isFinite(perToken)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(perToken * 1_000_000);
}

/** 135 → "2 h 15 min"; 40 → "40 min". */
export function formatMinutes(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${formatCount(h)} h ${rest} min` : `${formatCount(h)} h`;
}

export function formatHours(minutes: number): string {
  return `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(minutes / 60)} h`;
}

export function formatPct(part: number, whole: number): string {
  if (whole <= 0) return '0%';
  return `${Math.round((part / whole) * 100)}%`;
}

/** Quotes a CSV cell (RFC 4180) and neutralises spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'string' ? value : String(value);
  if (/^[=+\-@\t\r]/.test(s) && typeof value === 'string') s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
