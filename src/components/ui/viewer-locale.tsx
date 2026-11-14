'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

/** App defaults (same as `DEFAULT_LOCALE` / `DEFAULT_TIME_ZONE` in lib/dates; components/ui can't import lib). */
export const DEFAULT_VIEWER_LOCALE = 'en-IN';
export const DEFAULT_VIEWER_TIME_ZONE = 'Asia/Kolkata';

export interface ViewerLocale {
  /** BCP 47 locale used by date components (month names, weekday labels, 12/24h). */
  locale: string;
  /** The viewer's IANA time zone (user.timeZone), used for "today" and "now". */
  timeZone: string;
}

const ViewerLocaleContext = createContext<ViewerLocale>({
  locale: DEFAULT_VIEWER_LOCALE,
  timeZone: DEFAULT_VIEWER_TIME_ZONE,
});

/**
 * Gives date components the viewer's locale and time zone, passed from the server (the shells mount it with
 * `viewer.timeZone`). Without it, components fall back to the app defaults — never to the device's own locale or
 * zone, which differ between the server render and the browser and cause hydration mismatches.
 */
export function ViewerLocaleProvider({
  locale = DEFAULT_VIEWER_LOCALE,
  timeZone = DEFAULT_VIEWER_TIME_ZONE,
  children,
}: Partial<ViewerLocale> & { children: ReactNode }) {
  const value = useMemo(() => ({ locale, timeZone }), [locale, timeZone]);
  return <ViewerLocaleContext.Provider value={value}>{children}</ViewerLocaleContext.Provider>;
}

/** The viewer's locale and time zone (app defaults outside a ViewerLocaleProvider). */
export function useViewerLocale(): ViewerLocale {
  return useContext(ViewerLocaleContext);
}

/**
 * The wall clock of `instant` in `timeZone`, as a Date whose *local* fields (getFullYear … getMinutes) carry that wall
 * time. The calendar primitives work on such local wall-clock dates, so "today" and the "now" line are the same on the
 * server and in the browser whatever zone each runs in.
 */
export function wallClockIn(timeZone: string, instant: Date = new Date()): Date {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(instant);
  } catch {
    // Unknown zone: fall back to the runtime's own clock rather than throwing during render.
    return new Date(instant.getTime());
  }
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return new Date(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}
