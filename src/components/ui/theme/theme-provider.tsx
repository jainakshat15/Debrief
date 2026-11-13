"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { BrandPreset, ResolvedTheme, ThemePreference } from "./brand-presets";
import {
  applyToDocument,
  getBrand,
  getPreference,
  getResolvedTheme,
  setBrand,
  setPreference,
  subscribe,
} from "./theme-store";

export interface ThemeContextValue {
  /** What the user chose: light, dark or system. */
  theme: ThemePreference;
  /** What is showing now (system resolved). */
  resolvedTheme: ResolvedTheme;
  /** The user's brand preset (an organisation's BrandStyle overrides it visually). */
  brand: BrandPreset;
  setTheme: (theme: ThemePreference) => void;
  setBrand: (brand: BrandPreset) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const serverPreference = (): ThemePreference => "system";
const serverResolved = (): ResolvedTheme => "light";
const serverBrand = (): BrandPreset => "teal";

function useThemeState(): ThemeContextValue {
  const theme = useSyncExternalStore(subscribe, getPreference, serverPreference);
  const resolvedTheme = useSyncExternalStore(subscribe, getResolvedTheme, serverResolved);
  const brand = useSyncExternalStore(subscribe, getBrand, serverBrand);
  return useMemo(
    () => ({ theme, resolvedTheme, brand, setTheme: setPreference, setBrand }),
    [theme, resolvedTheme, brand],
  );
}

/**
 * Provides theme state. The no-flash script in the root layout applies the theme before paint; this
 * provider keeps <html> in sync afterwards (system changes, dev Strict Mode remounts).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const value = useThemeState();
  useLayoutEffect(() => {
    applyToDocument();
  }, [value.theme, value.resolvedTheme, value.brand]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Theme state and setters. Works inside or outside ThemeProvider (state lives in a cookie-backed store). */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const own = useThemeState();
  return ctx ?? own;
}
