'use client';

import { RefreshCw } from 'lucide-react';
import { Alert, Button, Card, CardBody, CardHeader, ProgressBar } from '@/components/ui';
import { tellApp, type AppState } from '@/lib/desktop/bridge';
import type { Run } from './use-run';

export function AppUpdates({ state, run }: { state: AppState; run: Run }) {
  const { update, version } = state;
  const working = state.jobs.some(
    (j) => !j.paused && ['downloading', 'transcribing', 'sending'].includes(j.phase),
  );
  const description: Record<typeof update.stage, string> = {
    current: update.checkedAt ? 'You have the newest version.' : `You have version ${version}.`,
    checking: 'Looking for updates.',
    available: `Version ${update.version} is ready to download.`,
    downloading: `Getting version ${update.version}.`,
    ready: `Version ${update.version} is ready.${state.settings.autoUpdate ? ' It installs when you close the app, or now.' : ''}`,
  };
  return (
    <Card data-testid="app-updates" data-stage={update.stage}>
      <CardHeader
        titleAs="h2"
        title={`Debrief ${version}`}
        description={description[update.stage]}
        actions={
          update.stage === 'available' || update.stage === 'ready' ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void run(tellApp('update_action', { action: 'install' }))}
            >
              {update.stage === 'ready' ? 'Restart and update' : 'Update now'}
            </Button>
          ) : (
            <Button
              size="sm"
              iconLeft={<RefreshCw aria-hidden />}
              loading={update.stage === 'checking'}
              disabled={update.stage === 'downloading'}
              onClick={() => void run(tellApp('update_action', { action: 'check' }))}
            >
              Check for updates
            </Button>
          )
        }
      />
      {(update.stage === 'downloading' || update.message || (update.stage === 'ready' && working)) && (
        <CardBody className="grid gap-3">
          {update.stage === 'downloading' && (
            <ProgressBar
              label="Downloading the update"
              value={update.totalBytes ? update.doneBytes : null}
              max={update.totalBytes ?? 1}
            />
          )}
          {update.stage === 'ready' && working && (
            <p className="text-small text-ink-2">
              A class is being turned into text. It goes on after the restart.
            </p>
          )}
          {update.message && <Alert tone="warning">{update.message}</Alert>}
        </CardBody>
      )}
    </Card>
  );
}
