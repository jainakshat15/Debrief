'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { tellApp, useAppState } from '@/lib/desktop/bridge';
import { pendingUpdates } from '@/lib/desktop/versions';
import { makeRun } from './use-run';

/** Nobody waits for this one: a slow look is enough. */
const EVERY_MS = 10_000;

/**
 * Bottom of the sidebar in the desktop app: how many updates wait, and the button that restarts into the newest.
 * Nothing in a browser, or when the app is up to date.
 */
export function AppUpdateCard({ releases, collapsed = false }: { releases: string[]; collapsed?: boolean }) {
  const { state, refresh } = useAppState(EVERY_MS);
  const [starting, setStarting] = useState(false);
  if (!state) return null;
  const { stage, version, message } = state.update;
  const count = pendingUpdates(releases, state.version, version);
  if (!count || stage === 'current' || stage === 'checking') return null;

  const ready = stage === 'ready';
  const loading = starting || stage === 'downloading';
  const updates = count === 1 ? '1 update' : `${count} updates`;
  const title = `${updates} ${ready ? 'ready' : stage === 'downloading' ? 'downloading' : 'waiting'}`;
  const action = ready ? 'Restart and update' : 'Update now';
  const install = () => {
    setStarting(true);
    void makeRun(refresh)(tellApp('update_action', { action: 'install' })).finally(() => setStarting(false));
  };

  if (collapsed)
    return (
      <span className="relative" data-testid="app-update-card" data-stage={stage}>
        <IconButton
          size="sm"
          variant="primary"
          label={loading ? title : `${title}. ${action}`}
          icon={<RefreshCw />}
          disabled={loading}
          onClick={install}
        />
      </span>
    );

  return (
    <section
      aria-label="App update"
      data-testid="app-update-card"
      data-stage={stage}
      className="mb-2 grid gap-2.5 rounded-md border border-line bg-surface-2 p-3 last:mb-0"
    >
      <div className="grid leading-tight">
        <p className="text-small font-semibold text-ink">{title}</p>
        <p className="text-caption text-ink-2">
          {message ?? (count > 1 ? `Straight to version ${version}` : `Version ${version}`)}
        </p>
      </div>
      <Button size="sm" variant="primary" iconLeft={<RefreshCw aria-hidden />} loading={loading} onClick={install}>
        {stage === 'downloading' ? 'Downloading' : action}
      </Button>
    </section>
  );
}
