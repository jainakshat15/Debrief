'use client';

import { useEffect } from 'react';
import { getDesktopApp, tellApp } from '@/lib/desktop/bridge';

const EVERY_MS = 20_000;

/** Tells the desktop app that someone is working here, so a model on this computer answers right away. */
export function AppActivity() {
  useEffect(() => {
    if (!getDesktopApp()) return;
    let last = 0;
    const active = () => {
      if (Date.now() - last < EVERY_MS || document.visibilityState !== 'visible') return;
      last = Date.now();
      tellApp('ai_wake').catch(() => {}); // an older app doesn't know this yet
    };
    active();
    const events = ['pointerdown', 'keydown', 'visibilitychange'] as const;
    for (const e of events) document.addEventListener(e, active, { passive: true });
    return () => {
      for (const e of events) document.removeEventListener(e, active);
    };
  }, []);
  return null;
}
