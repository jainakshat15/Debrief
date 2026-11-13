"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Breakpoints shared with globals.css: phone <= 640px, handheld (phones + tablets) <= 900px. */
export const PHONE_QUERY = "(max-width: 640px)";
export const HANDHELD_QUERY = "(max-width: 900px)";

/** Subscribe to a media query. Returns `false` on the server and during hydration's first pass. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  const getSnapshot = useCallback(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

export function useIsPhone(): boolean {
  return useMediaQuery(PHONE_QUERY);
}

export function useIsHandheld(): boolean {
  return useMediaQuery(HANDHELD_QUERY);
}
