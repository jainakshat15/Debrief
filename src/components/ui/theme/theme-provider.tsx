'use client';

import { useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { BrandPreset, ResolvedTheme, ThemePreference } from './brand-presets';
import {
  applyToDocument,
  getBrand,
  getPreference,
  getResolvedTheme,
  setBrand,
  setPreference,
  subscribe,
} from './theme-store';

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

const serverPreference = (): ThemePreference => 'system';
const serverResolved = (): ResolvedTheme => 'light';
const serverBrand = (): BrandPreset => 'teal';

/**
 * Theme state and setters, read straight from the cookie-backed store with `useSyncExternalStore`.
 *
 * Every consumer subscribes itself instead of reading a React context: a context value that changes right after the
 * root hydrates (the device's saved theme differs from the server default) would propagate into Suspense boundaries
 * that haven't hydrated yet (streamed sections such as /teach/settings?section=account) and make them render the new
 * value against server HTML rendered with the default — a hydration mismatch. `useSyncExternalStore` renders the
 * server snapshot while each component hydrates and switches to the real value right after.
 */
export function useTheme(): ThemeContextValue {
  const theme = useSyncExternalStore(subscribe, getPreference, serverPreference);
  const resolvedTheme = useSyncExternalStore(subscribe, getResolvedTheme, serverResolved);
  const brand = useSyncExternalStore(subscribe, getBrand, serverBrand);
  return useMemo(
    () => ({ theme, resolvedTheme, brand, setTheme: setPreference, setBrand }),
    [theme, resolvedTheme, brand],
  );
}

/**
 * Keeps <html> in sync with the theme store (system changes, dev Strict Mode remounts). The no-flash script in the
 * root layout applies the theme before paint. Mount once, in the root layout; `useTheme()` works anywhere.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { theme, resolvedTheme, brand } = useTheme();
  useLayoutEffect(() => {
    applyToDocument();
  }, [theme, resolvedTheme, brand]);
  return children;
}
