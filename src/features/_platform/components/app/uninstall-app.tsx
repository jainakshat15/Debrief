'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, Card, CardHeader, ConfirmDialog } from '@/components/ui';
import { tellApp, type AppState } from '@/lib/desktop/bridge';
import type { Run } from './use-run';

const HOW: Record<AppState['os'], string> = {
  windows: 'Open Windows Settings, then Apps, and uninstall Debrief. The speech and AI models it downloaded go with it.',
  linux: 'Remove Debrief with your software manager. The speech and AI models it downloaded go with it.',
  macos: '',
};

/** Where there is no uninstaller (Mac, AppImage), throwing the app away would leave gigabytes of models behind. */
export function UninstallApp({ state, run }: { state: AppState; run: Run }) {
  const [asking, setAsking] = useState(false);
  const here = state.uninstall === 'here';
  return (
    <Card data-testid="app-uninstall">
      <CardHeader
        titleAs="h2"
        title="Uninstall Debrief"
        description={
          here
            ? `Removes the app and the speech and AI models it downloaded. ${state.os === 'macos' ? 'Moving the app to the Trash' : 'Deleting the app file'} yourself would leave the models behind.`
            : HOW[state.os]
        }
        actions={
          here && (
            <Button size="sm" variant="danger" iconLeft={<Trash2 aria-hidden />} onClick={() => setAsking(true)}>
              Uninstall
            </Button>
          )
        }
      />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title="Uninstall Debrief?"
        description="The app closes and is removed, with every model it downloaded. Your classes, recordings and transcripts stay in Debrief on the web."
        confirmLabel="Uninstall"
        onConfirm={() => run(tellApp('uninstall'))}
      />
    </Card>
  );
}
