/**
 * Brand presets: the accent family for light and dark. The same values live in
 * src/app/globals.css under [data-brand="…"] (brand-presets.test.ts keeps them in sync).
 */
export const BRAND_PRESETS = ["teal", "indigo", "orange", "rose", "slate"] as const;
export type BrandPreset = (typeof BRAND_PRESETS)[number];

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export interface AccentTokens {
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentInk: string;
  accentContrast: string;
}

export const BRAND_LABELS: Record<BrandPreset, string> = {
  teal: "Teal",
  indigo: "Indigo",
  orange: "Orange",
  rose: "Rose",
  slate: "Slate",
};

export const BRAND_PRESET_TOKENS: Record<BrandPreset, Record<ResolvedTheme, AccentTokens>> = {
  teal: {
    light: { accent: "#0d7a68", accentHover: "#0a6656", accentSoft: "#dbf0ea", accentInk: "#0b6a5a", accentContrast: "#ffffff" },
    dark: { accent: "#3bc2a6", accentHover: "#5ad3b9", accentSoft: "#123a32", accentInk: "#5ad3b9", accentContrast: "#052019" },
  },
  indigo: {
    light: { accent: "#4f46e5", accentHover: "#4338ca", accentSoft: "#e7e8fb", accentInk: "#4338ca", accentContrast: "#ffffff" },
    dark: { accent: "#8b93f8", accentHover: "#a5acfa", accentSoft: "#23264d", accentInk: "#a5acfa", accentContrast: "#0e1033" },
  },
  orange: {
    light: { accent: "#c2410c", accentHover: "#9a3412", accentSoft: "#fce9dd", accentInk: "#a8380a", accentContrast: "#ffffff" },
    dark: { accent: "#fb8b4b", accentHover: "#fda36f", accentSoft: "#3d2112", accentInk: "#fda36f", accentContrast: "#2a1003" },
  },
  rose: {
    light: { accent: "#be185d", accentHover: "#9d174d", accentSoft: "#fbe4ee", accentInk: "#a3154f", accentContrast: "#ffffff" },
    dark: { accent: "#f472a8", accentHover: "#f79bc2", accentSoft: "#3f1a2a", accentInk: "#f79bc2", accentContrast: "#2e0716" },
  },
  slate: {
    light: { accent: "#334155", accentHover: "#1e293b", accentSoft: "#e5e9ef", accentInk: "#334155", accentContrast: "#ffffff" },
    dark: { accent: "#a5b4c8", accentHover: "#c3cedc", accentSoft: "#222c3a", accentInk: "#c3cedc", accentContrast: "#0f172a" },
  },
};

export function isBrandPreset(value: unknown): value is BrandPreset {
  return typeof value === "string" && (BRAND_PRESETS as readonly string[]).includes(value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/** Cookie names (also read by the no-flash script). */
export const THEME_COOKIE = "debrief-theme";
export const BRAND_COOKIE = "debrief-brand";
