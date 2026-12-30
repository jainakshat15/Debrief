'use client';

import NextLink from 'next/link';
import { useState, type ReactNode } from 'react';
import { Check, Cpu, Download, Pause, Play, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  ProgressBar,
  Select,
  Spinner,
  Switch,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import {
  fmtBytes,
  tellApp,
  useAppState,
  useDesktopApp,
  type AppJob,
  type AppModel,
  type AppSettings,
  type AppState,
} from '@/lib/desktop/bridge';

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

const LANGUAGE: Record<string, string> = { hi: 'Hindi', en: 'English' };
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function DesktopHome({ changelog, latest }: { changelog: ChangelogEntry[]; latest: string | null }) {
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
          description="The same Debrief you see here, for Windows, Mac and Linux. After each class it makes a transcript with speaker names, on your computer. The audio never goes to a speech company."
        />
        <CardBody>
          <Button asChild variant="primary" iconLeft={<Download aria-hidden />}>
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
  /** Tells the app something, shows what went wrong if it did, and updates the page right away. */
  const run = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That didn’t work.');
    }
    refresh();
  };
  return (
    <div className="grid max-w-[860px] gap-4">
      {!state.online && (
        <Alert tone="warning" title="No internet">
          Downloads and finished transcripts wait here and go on by themselves.
        </Alert>
      )}
      <Updates state={state} run={run} />
      <Queue state={state} run={run} />
      <Models state={state} run={run} />
      <Settings settings={state.settings} model={state.models.find((m) => m.inUse)} run={run} />
      <WhatsNew changelog={changelog} current={state.version} />
    </div>
  );
}

type Run = (work: Promise<unknown>) => Promise<void>;

// ------------------------------------------------------------------------------------------------------------ updates

function Updates({ state, run }: { state: AppState; run: Run }) {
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

function WhatsNew({ changelog, current }: { changelog: ChangelogEntry[]; current?: string }) {
  const [all, setAll] = useState(false);
  return (
    <Card>
      <CardHeader titleAs="h2" title="What’s new" />
      <CardBody className="grid gap-5">
        {changelog.slice(0, all ? undefined : 3).map((e) => (
          <section key={e.version} className="grid gap-2">
            <h3 className="flex flex-wrap items-center gap-2 text-h4">
              Version {e.version}
              <span className="text-small font-normal text-ink-3">{day(e.date)}</span>
              {e.version === current && <Badge tone="accent">Installed</Badge>}
            </h3>
            <ul className="grid list-disc gap-1 pl-5 text-small text-ink-2">
              {e.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
        {!all && changelog.length > 3 && (
          <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setAll(true)}>
            Show older versions
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

// -------------------------------------------------------------------------------------------------------------- queue

export function jobText(job: AppJob, state: Pick<AppState, 'models' | 'signedIn' | 'online'>): string {
  if (job.phase === 'done') return 'Transcript saved';
  if (job.phase === 'failed') return job.message ?? 'Couldn’t be turned into text.';
  if (job.paused)
    return job.progress > 0 && job.phase !== 'waiting'
      ? `Paused at ${Math.round(job.progress * 100)}%`
      : 'Paused';
  if (job.phase === 'downloading') return 'Getting the video';
  if (job.phase === 'transcribing') return 'Turning speech into text';
  if (job.phase === 'sending') return 'Saving the transcript';
  if (job.message) return job.message;
  if (state.signedIn === false) return 'Waiting for you to sign in';
  if (!state.models.some((m) => m.inUse && m.status === 'ready')) return 'Waiting for the speech model';
  return 'Waiting';
}

function Queue({ state, run }: { state: AppState; run: Run }) {
  const act = (id: string, action: 'pause' | 'resume' | 'retry' | 'remove') =>
    void run(tellApp('job_action', { id, action }));
  const open = state.jobs.filter((j) => j.phase !== 'done');
  const done = state.jobs
    .filter((j) => j.phase === 'done')
    .reverse()
    .slice(0, 5);
  return (
    <Card data-testid="app-queue">
      <CardHeader
        titleAs="h2"
        title="Transcripts"
        description="One class at a time, in the background. You can close the app any time; it goes on where it stopped."
        actions={
          <Button
            size="sm"
            iconLeft={<RefreshCw aria-hidden />}
            onClick={() => void run(tellApp('check_recordings'))}
          >
            Look for recordings
          </Button>
        }
      />
      <CardBody>
        {open.length + done.length === 0 ? (
          <EmptyState title="Nothing to do" description="New class recordings show up here by themselves." />
        ) : (
          <ul className="grid divide-y divide-line">
            {[...open, ...done].map((j) => (
              <li
                key={j.id}
                data-testid="app-job"
                data-phase={j.phase}
                className="grid gap-2 py-3 first:pt-0 last:pb-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid min-w-0 grow gap-0.5">
                    <NextLink
                      href={`/teach/classes/${j.classId}?tab=recording`}
                      className="truncate font-semibold text-ink hover:underline"
                    >
                      {j.title || 'Class'}
                    </NextLink>
                    <span
                      className={j.phase === 'failed' ? 'text-small text-danger' : 'text-small text-ink-3'}
                    >
                      {jobText(j, state)}
                    </span>
                  </div>
                  {j.phase === 'done' ? (
                    <Badge tone="success" icon={<Check aria-hidden />}>
                      Done
                    </Badge>
                  ) : j.phase === 'failed' ? (
                    <Button size="sm" iconLeft={<RotateCcw aria-hidden />} onClick={() => act(j.id, 'retry')}>
                      Try again
                    </Button>
                  ) : j.paused ? (
                    <Button size="sm" iconLeft={<Play aria-hidden />} onClick={() => act(j.id, 'resume')}>
                      Go on
                    </Button>
                  ) : (
                    <Button size="sm" iconLeft={<Pause aria-hidden />} onClick={() => act(j.id, 'pause')}>
                      Pause
                    </Button>
                  )}
                  {j.phase !== 'done' && (
                    <IconButton
                      size="sm"
                      variant="ghost"
                      icon={<X />}
                      label={`Take ${j.title || 'this class'} off the list`}
                      onClick={() => act(j.id, 'remove')}
                    />
                  )}
                </div>
                {(j.phase === 'downloading' || j.phase === 'transcribing') && (
                  <ProgressBar label={jobText(j, state)} hideLabel value={j.progress} max={1} />
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------------------- models

const FIT: Record<AppModel['fit'], { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  good: { tone: 'success', text: 'Runs well on this computer' },
  slow: { tone: 'warning', text: 'Works, but slowly here' },
  too_big: { tone: 'danger', text: 'Needs more memory than this computer has' },
};

function Models({ state, run }: { state: AppState; run: Run }) {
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
          <ModelRow key={m.id} model={m} run={run} />
        ))}
      </CardBody>
    </Card>
  );
}

function ModelRow({ model: m, run }: { model: AppModel; run: Run }) {
  const [deleting, setDeleting] = useState(false);
  const act = (action: 'download' | 'pause' | 'use' | 'delete') =>
    run(tellApp('model_action', { id: m.id, action }));
  const loading = m.status === 'downloading' || m.status === 'waiting';
  const buttons: ReactNode = loading ? (
    <Button size="sm" iconLeft={<Pause aria-hidden />} onClick={() => void act('pause')}>
      Pause
    </Button>
  ) : m.status === 'ready' ? (
    !m.inUse && (
      <Button size="sm" onClick={() => void act('use')}>
        Use this model
      </Button>
    )
  ) : (
    <Button
      size="sm"
      variant={m.suggested ? 'primary' : 'secondary'}
      disabled={m.fit === 'too_big'}
      iconLeft={<Download aria-hidden />}
      onClick={() => void act('download')}
    >
      {m.status === 'paused' ? 'Go on' : m.status === 'failed' ? 'Try again' : 'Download'}
    </Button>
  );
  return (
    <section
      data-testid={`model-${m.id}`}
      data-status={m.status}
      aria-label={m.name}
      className={`grid gap-2 rounded-md border p-4 ${m.inUse ? 'border-accent bg-accent-soft' : 'border-line'}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-h4">{m.name}</h3>
        {m.inUse && <Badge tone="accent">In use</Badge>}
        {m.suggested && <Badge tone="info">Suggested</Badge>}
        {m.tags.map((t) => (
          <Badge key={t}>{t}</Badge>
        ))}
        <span className="grow" />
        {buttons}
        {(m.status === 'ready' || m.doneBytes > 0) && !loading && (
          <IconButton
            size="sm"
            variant="ghost"
            icon={<Trash2 />}
            label={`Delete ${m.name}`}
            onClick={() => setDeleting(true)}
          />
        )}
      </div>
      <p className="text-small text-ink-2">{m.summary}</p>
      <p className={`flex flex-wrap gap-x-4 gap-y-1 text-small ${m.inUse ? 'text-ink-2' : 'text-ink-3'}`}>
        <span>{fmtBytes(m.sizeBytes)} download</span>
        <span>{m.languages.map((l) => LANGUAGE[l] ?? l).join(', ')}</span>
        <span>
          Made for {m.ramGb} GB memory, {m.cores} threads or more
        </span>
      </p>
      <p className="flex items-center gap-1.5 text-small">
        <Cpu aria-hidden className="size-4 text-ink-3" />
        <Badge tone={FIT[m.fit].tone}>{FIT[m.fit].text}</Badge>
      </p>
      {(loading || m.status === 'paused') && (
        <ProgressBar
          label={m.status === 'paused' ? 'Paused' : 'Downloading'}
          value={m.status === 'waiting' && m.doneBytes === 0 ? null : m.doneBytes}
          max={m.sizeBytes}
          valueText={`${fmtBytes(m.doneBytes)} of ${fmtBytes(m.sizeBytes)}`}
          showValue
        />
      )}
      {m.message && <Alert tone="warning">{m.message}</Alert>}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        tone="danger"
        title={`Delete ${m.name}?`}
        description={`Frees ${fmtBytes(m.doneBytes || m.sizeBytes)}. You can download it again later. Your transcripts stay.`}
        confirmLabel="Delete"
        onConfirm={() => act('delete')}
      />
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------------- settings

function Settings({ settings, model, run }: { settings: AppSettings; model?: AppModel; run: Run }) {
  const set = (patch: Partial<AppSettings>) =>
    void run(tellApp('set_settings', { settings: { ...settings, ...patch } }));
  return (
    <Card data-testid="app-settings">
      <CardHeader titleAs="h2" title="App settings" />
      <CardBody className="grid gap-4">
        <Switch
          label="Make transcripts by itself"
          description="Every new class recording is turned into text without asking."
          checked={settings.autoTranscribe}
          onCheckedChange={(autoTranscribe) => set({ autoTranscribe })}
        />
        <Switch
          label="Update the app by itself"
          description="New versions download in the background and install when you close the app."
          checked={settings.autoUpdate}
          onCheckedChange={(autoUpdate) => set({ autoUpdate })}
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
            {model.name} only understands {model.languages.map((l) => LANGUAGE[l] ?? l).join(' and ')}. For Hindi classes, use
            Debrief Core.
          </Alert>
        )}
      </CardBody>
    </Card>
  );
}
