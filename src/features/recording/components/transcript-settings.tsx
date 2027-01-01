'use client';

import NextLink from 'next/link';
import { Download } from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Select,
  Spinner,
  Switch,
} from '@/components/ui';
import { makeRun, ModelCard, type Run } from '@/features/_platform/client';
import { fmtBytes, tellApp, useAppState, useDesktopApp, type AppSettings, type AppState } from '@/lib/desktop/bridge';

const LANGUAGE: Record<string, string> = { hi: 'Hindi', en: 'English' };

/** Settings → Transcripts. The work happens in the desktop app; a browser shows where to get it. */
export function TranscriptSettings() {
  const app = useDesktopApp();
  const { state, failed, refresh } = useAppState();
  if (!app)
    return (
      <Card className="max-w-[760px]">
        <CardHeader
          titleAs="h2"
          title="Transcripts are made in the desktop app"
          description="It writes down who said what in each class, on your own computer and for free. The audio never goes to a speech company. Open Settings in the app to choose the speech model."
        />
        <CardBody>
          <Button asChild variant="primary" iconLeft={<Download aria-hidden />}>
            <NextLink href="/download">Get the desktop app</NextLink>
          </Button>
        </CardBody>
      </Card>
    );
  if (!state) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner label="Asking the app" />;
  const run = makeRun(refresh);
  return (
    <div className="grid max-w-[860px] gap-4">
      <HowItWorks state={state} run={run} />
      <SpeechModels state={state} run={run} />
    </div>
  );
}

function HowItWorks({ state, run }: { state: AppState; run: Run }) {
  const { settings } = state;
  const model = state.models.find((m) => m.inUse);
  const better = state.models.find((m) => m.languages.includes(settings.language));
  const set = (patch: Partial<AppSettings>) =>
    void run(tellApp('set_settings', { settings: { ...settings, ...patch } }));
  return (
    <Card data-testid="transcript-settings">
      <CardHeader titleAs="h2" title="Making transcripts" />
      <CardBody className="grid gap-4">
        <Switch
          label="Make transcripts by itself"
          description="Every new class recording is turned into text without asking."
          checked={settings.autoTranscribe}
          onCheckedChange={(autoTranscribe) => set({ autoTranscribe })}
        />
        <Field
          label="Language of your classes"
          hint="Choosing one is a little more accurate. Used for the next recording."
        >
          <Select
            className="max-w-[320px]"
            value={settings.language}
            onValueChange={(v) => set({ language: v as AppSettings['language'] })}
            options={[
              { value: 'auto', label: 'Find out by itself' },
              { value: 'hi', label: 'Mostly Hindi' },
              { value: 'en', label: 'Mostly English' },
            ]}
          />
        </Field>
        {model && settings.language !== 'auto' && !model.languages.includes(settings.language) && (
          <Alert tone="warning">
            {model.name} only understands {model.languages.map((l) => LANGUAGE[l] ?? l).join(' and ')}.
            {better && ` For ${LANGUAGE[settings.language]} classes, use ${better.name}.`}
          </Alert>
        )}
      </CardBody>
    </Card>
  );
}

function SpeechModels({ state, run }: { state: AppState; run: Run }) {
  const { hardware } = state;
  const suggested = state.models.find((m) => m.suggested);
  const inUse = state.models.find((m) => m.inUse);
  return (
    <Card data-testid="app-models">
      <CardHeader
        titleAs="h2"
        title="Speech model"
        description={
          <>
            Your computer: {hardware.cpu || 'processor'}, {hardware.cores} threads,{' '}
            {Math.round(hardware.ramGb)} GB memory
            {state.freeDiskBytes !== null && `, ${fmtBytes(state.freeDiskBytes)} free`}.
            {suggested && ` We suggest ${suggested.name}.`}
          </>
        }
      />
      <CardBody className="grid gap-3">
        {suggested && inUse && inUse.id !== suggested.id && inUse.fit !== 'good' && (
          <Alert tone="info">
            {inUse.name} is slow on this computer. {suggested.name} suits it better.
          </Alert>
        )}
        {state.models.map((m) => (
          <ModelCard
            key={m.id}
            model={m}
            facts={[
              `${fmtBytes(m.sizeBytes)} download`,
              m.languages.map((l) => LANGUAGE[l] ?? l).join(', '),
              `Made for ${m.ramGb} GB memory, ${m.cores} threads or more`,
            ]}
            keeps="Your transcripts stay."
            onAction={(action) => run(tellApp('model_action', { id: m.id, action }))}
          />
        ))}
      </CardBody>
    </Card>
  );
}
