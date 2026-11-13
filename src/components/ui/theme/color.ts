import type { AccentTokens, ResolvedTheme } from "./brand-presets";

/** Pure colour helpers used to derive a contrast-safe accent family from an institute's brand colour. */

export type Rgb = readonly [number, number, number];

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Accepts `#abc`, `#aabbcc` (with or without `#`). Returns null for anything else. */
export function parseHex(input: string): Rgb | null {
  const match = HEX_RE.exec(input.trim());
  const body = match?.[1];
  if (!body) return null;
  const full = body.length === 3 ? body.replace(/./g, (c) => c + c) : body;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function isHexColor(input: unknown): input is string {
  return typeof input === "string" && HEX_RE.test(input.trim());
}

export function toHex([r, g, b]: Rgb): string {
  const h = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2 contrast ratio between two colours (1–21). */
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Mix `a` towards `b`; amount 0 = a, 1 = b. */
export function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount];
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const LIGHT_SURFACE: Rgb = [255, 255, 255];
const DARK_SURFACE: Rgb = [20, 28, 27]; // --surface (dark)
const DARK_INK: Rgb = [8, 16, 15];

/** Move `color` towards `target` in small steps until it reaches `ratio` against `against`. */
function pushUntil(color: Rgb, target: Rgb, against: Rgb, ratio: number): Rgb {
  let current = color;
  for (let i = 0; i <= 40 && contrast(current, against) < ratio; i++) {
    current = mix(color, target, i / 40);
  }
  return current;
}

function bestText(on: Rgb, light: Rgb, dark: Rgb): Rgb {
  return contrast(on, light) >= contrast(on, dark) ? light : dark;
}

/**
 * Derive the accent family for one theme from a brand colour.
 * Guarantees: accent ≥ 4.5:1 against the surface, accent-contrast ≥ 4.5:1 on accent,
 * accent-ink ≥ 4.5:1 on accent-soft.
 */
export function deriveAccent(hex: string, theme: ResolvedTheme): AccentTokens | null {
  const base = parseHex(hex);
  if (!base) return null;
  if (theme === "light") {
    const accent = pushUntil(base, BLACK, LIGHT_SURFACE, 4.5);
    const soft = mix(accent, WHITE, 0.88);
    return {
      accent: toHex(accent),
      accentHover: toHex(mix(accent, BLACK, 0.15)),
      accentSoft: toHex(soft),
      accentInk: toHex(pushUntil(accent, BLACK, soft, 4.5)),
      accentContrast: toHex(bestText(accent, WHITE, DARK_INK)),
    };
  }
  const accent = pushUntil(base, WHITE, DARK_SURFACE, 4.5);
  const soft = mix(accent, DARK_SURFACE, 0.78);
  return {
    accent: toHex(accent),
    accentHover: toHex(mix(accent, WHITE, 0.15)),
    accentSoft: toHex(soft),
    accentInk: toHex(pushUntil(accent, WHITE, soft, 4.5)),
    accentContrast: toHex(bestText(accent, WHITE, DARK_INK)),
  };
}

/** Serialise accent tokens to CSS custom property declarations. */
export function accentToCss(tokens: AccentTokens): string {
  return [
    `--accent:${tokens.accent}`,
    `--accent-hover:${tokens.accentHover}`,
    `--accent-soft:${tokens.accentSoft}`,
    `--accent-ink:${tokens.accentInk}`,
    `--accent-contrast:${tokens.accentContrast}`,
    `--data-1:${tokens.accent}`,
  ].join(";");
}
