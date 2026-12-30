'use client';

import { useEffect, useState } from 'react';

/**
 * Asks the extension's page script whether it is here: its version, null when it isn't, `undefined` while we don't
 * know yet. `watch` keeps asking, so a page moves on by itself once the extension is installed.
 */
export function useRecorderVersion(watch: boolean): string | null | undefined {
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { source?: string; version?: string } | null;
      if (e.source === window && data?.source === 'debrief-recorder') setVersion(data.version ?? '');
    };
    window.addEventListener('message', onMessage);
    const ping = () => window.postMessage({ source: 'debrief-site', type: 'ping' }, window.location.origin);
    ping();
    const first = window.setTimeout(() => setVersion((v) => (v === undefined ? null : v)), 1200);
    const again = watch ? window.setInterval(ping, 2000) : 0;
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, [watch]);
  return version;
}
