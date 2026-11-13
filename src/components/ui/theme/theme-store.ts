import {
  BRAND_COOKIE,
  THEME_COOKIE,
  isBrandPreset,
  isThemePreference,
  type BrandPreset,
  type ResolvedTheme,
  type ThemePreference,
} from "./brand-presets";

/** Tiny external store for the theme preference and brand preset (cookie-backed). Client only. */

type Listener = () => void;
const listeners = new Set<Listener>();
const MEDIA = "(prefers-color-scheme: dark)";
const YEAR = 60 * 60 * 24 * 365;

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, value: string): void {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR}; SameSite=Lax`;
}

function emit(): void {
  for (const l of listeners) l();
}

export function getPreference(): ThemePreference {
  const value = readCookie(THEME_COOKIE);
  return isThemePreference(value) ? value : "system";
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia(MEDIA).matches ? "dark" : "light";
}

export function getResolvedTheme(): ResolvedTheme {
  const pref = getPreference();
  return pref === "system" ? getSystemTheme() : pref;
}

export function getBrand(): BrandPreset {
  const value = readCookie(BRAND_COOKIE);
  return isBrandPreset(value) ? value : "teal";
}

/** Write the current preference to <html> (data-theme, data-brand). */
export function applyToDocument(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", getResolvedTheme());
  const brand = getBrand();
  if (brand === "teal") root.removeAttribute("data-brand");
  else root.setAttribute("data-brand", brand);
}

export function setPreference(pref: ThemePreference): void {
  writeCookie(THEME_COOKIE, pref);
  applyToDocument();
  emit();
}

export function setBrand(brand: BrandPreset): void {
  writeCookie(BRAND_COOKIE, brand);
  applyToDocument();
  emit();
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  let media: MediaQueryList | null = null;
  const onMedia = () => {
    applyToDocument();
    listener();
  };
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    media = window.matchMedia(MEDIA);
    media.addEventListener("change", onMedia);
  }
  return () => {
    listeners.delete(listener);
    media?.removeEventListener("change", onMedia);
  };
}
