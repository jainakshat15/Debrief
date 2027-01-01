'use client';

import NextLink from 'next/link';
import { Download } from 'lucide-react';
import { Alert, Button, Card, CardBody, CardHeader, Spinner, Switch } from '@/components/ui';
import { tellApp, useAppState, useDesktopApp } from '@/lib/desktop/bridge';
import { AppUpdates } from './app-updates';
import { makeRun } from './use-run';
import { UninstallApp } from './uninstall-app';
import { WhatsNew, type ChangelogEntry } from './whats-new';

/** Settings → Desktop app: updates inside the app, the download in a browser. */
export function DesktopAppSettings({ changelog, latest }: { changelog: ChangelogEntry[]; latest: string | null }) {
  const app = useDesktopApp();
  return app ? <InApp changelog={changelog} /> : <InBrowser changelog={changelog} latest={latest} />;
}

function InBrowser({ changelog, latest }: { changelog: ChangelogEntry[]; latest: string | null }) {
  return (
    <div className="grid max-w-[760px] gap-4">
      <Card>
        <CardHeader
          titleAs="h2"
          title="Get the app"
          description="The same Debrief you see here, for Windows, Mac and Linux. It turns your classes into text and can run AI on your own computer, for free."
        />
        <CardBody>
          <Button asChild variant="primary" iconLeft={<Download aria-hidden />} className="justify-self-start">
            <NextLink href="/download">Download Debrief{latest ? ` ${latest}` : ''}</NextLink>
          </Button>
        </CardBody>
      </Card>
      <WhatsNew changelog={changelog} />
    </div>
  );
}

function InApp({ changelog }: { changelog: ChangelogEntry[] }) {
  const { state, failed, refresh } = useAppState();
  if (!state) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner label="Asking the app" />;
  const run = makeRun(refresh);
  return (
    <div className="grid max-w-[760px] gap-4">
      <AppUpdates state={state} run={run} />
      <Card data-testid="app-settings">
        <CardHeader titleAs="h2" title="Automatic updates" />
        <CardBody>
          <Switch
            label="Update the app by itself"
            description="New versions download in the background and install when you close the app."
            checked={state.settings.autoUpdate}
            onCheckedChange={(autoUpdate) =>
              void run(tellApp('set_settings', { settings: { ...state.settings, autoUpdate } }))
            }
          />
        </CardBody>
      </Card>
      <WhatsNew changelog={changelog} current={state.version} />
      {state.uninstall && <UninstallApp state={state} run={run} />}
    </div>
  );
}
