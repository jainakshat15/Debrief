'use client';

import { useEffect, useRef } from 'react';

/**
 * Calls `tick` every `intervalMs` while the tab is visible, immediately when it becomes visible again, and never
 * concurrently. Backs off (x2, up to 60 s) after failures so a flaky network doesn't hammer the server.
 */
export function useVisiblePoll(tick: () => Promise<void>, intervalMs: number, enabled = true): void {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let delay = intervalMs;
    let stopped = false;

    const schedule = () => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, delay);
    };
    const run = async () => {
      if (stopped || running) return;
      if (document.visibilityState !== 'visible') return;
      running = true;
      try {
        await tickRef.current();
        delay = intervalMs;
      } catch {
        delay = Math.min(delay * 2, 60_000);
      } finally {
        running = false;
        schedule();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    schedule();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs, enabled]);
}
