'use client';

import { useEffect } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Download } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, CopyButton, Spinner } from '@/components/ui';
import {
  fmtBytes,
  tellApp,
  useAppState,
  useDesktopApp,
  type AiAction,
  type AiState,
  type AppState,
} from '@/lib/desktop/bridge';
import { CLOUD_AI_OFFERED } from '@/lib/ai/cloud';
import { llmFit, suggestedLlm, type Llm } from '@/lib/desktop/llm-fit';
import { useAction } from '@/lib/actions/use-action';
import { removeAiAction } from '../../actions/ai';
import type { AiConnectionView } from '../../server/ai-connections';
import { ModelCard } from '../app/model-card';
import { makeRun, type Run } from '../app/use-run';

/** Models on this computer. Only the desktop app can run them; a browser shows where to get it. */
export function LocalAi({ connection, llms }: { connection: AiConnectionView | null; llms: readonly Llm[] }) {
  const app = useDesktopApp();
  const { state, failed, refresh } = useAppState();
  if (!app)
    return (
      <Card>
        <CardHeader
          titleAs="h3"
          title="Set this up in the Debrief app"
          description="Open Settings → AI in the app, press Download on the model it suggests, and you’re done. If you use Ollama, the app finds it by itself."
        />
        <CardBody>
          <Button asChild variant="primary" iconLeft={<Download aria-hidden />} className="justify-self-start">
            <NextLink href="/download">Get the desktop app</NextLink>
          </Button>
        </CardBody>
      </Card>
    );
  if (!state) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner label="Asking the app" />;
  if (!state.ai)
    return (
      <Alert tone="info" title="Update the app first">
        This needs a newer version of the app. Go to Settings → Desktop app to get it.
      </Alert>
    );
  return <InApp state={state} ai={state.ai} connection={connection} llms={llms} run={makeRun(refresh)} />;
}

function InApp({
  state,
  ai,
  connection,
  llms,
  run,
}: {
  state: AppState;
  ai: AiState;
  connection: AiConnectionView | null;
  llms: readonly Llm[];
  run: Run;
}) {
  const router = useRouter();
  const { chosen } = ai;
  const connected = chosen?.connected ? `${chosen.runtime}:${chosen.model}` : null;
  // The app told Debrief about the model: everything that uses AI has just appeared.
  useEffect(() => {
    if (connected) router.refresh();
  }, [connected, router]);

  const remove = useAction(removeAiAction);
  const act = async (runtime: AiAction['runtime'], id: string, action: AiAction['action']) => {
    await run(tellApp('ai_action', { runtime, id, action }));
    // Without its model nothing can answer: AI goes off instead of waiting for ever.
    if (action === 'delete' && connection?.model === id) {
      await remove.execute({ provider: 'local' });
      router.refresh();
    }
  };
  const inUse = (runtime: AiAction['runtime'], id: string) =>
    !!connection?.active && connected === `${runtime}:${id}` && connection.model === id;

  const { hardware } = state;
  const pc = { ramGb: hardware.ramGb, realCores: hardware.realCores ?? hardware.cores / 2, appleChip: !!hardware.appleChip };
  const best = suggestedLlm(llms, pc);
  const elsewhere = connection?.active && !chosen;
  return (
    <div className="grid gap-3" data-testid="local-ai">
      <p className="text-small text-ink-2">
        Your computer: {hardware.cpu || 'processor'}, {pc.realCores} cores, {Math.round(pc.ramGb)} GB memory
        {state.freeDiskBytes !== null && `, ${fmtBytes(state.freeDiskBytes)} free`}.{' '}
        {best
          ? `We suggest ${best.name}.`
          : CLOUD_AI_OFFERED
            ? 'It is a bit small for this: a cloud AI below will be much faster.'
            : llms.some((m) => llmFit(m, pc) === 'slow')
              ? 'It is a bit small for this: AI works, but slowly.'
              : 'It is too small for these models.'}
      </p>
      {elsewhere && (
        <Alert tone="info">Your AI runs on another computer of yours. Choosing a model here moves it to this one.</Alert>
      )}
      {ai.starting && <Alert tone="info">Starting the model and trying it out. The first time takes a minute or two.</Alert>}
      {chosen?.message && !ai.starting && (
        <Alert
          tone="warning"
          action={
            <Button size="sm" onClick={() => void act(chosen.runtime, chosen.model, 'use')}>
              Try again
            </Button>
          }
        >
          {chosen.message}
        </Alert>
      )}
      {ai.supported ? (
        ai.models.map((m) => {
          const about = llms.find((l) => l.id === m.id);
          if (!about) return null;
          return (
            <ModelCard
              key={m.id}
              model={{ ...about, ...m, fit: llmFit(about, pc), suggested: about === best, inUse: inUse('builtin', m.id) }}
              facts={[
                `${fmtBytes(m.sizeBytes)} download`,
                about.ramGb
                  ? `Made for ${about.ramGb} GB memory, ${about.cores} cores or more`
                  : `Made for Macs with an Apple chip and ${about.appleRamGb} GB memory`,
              ]}
              keeps="Everything it wrote stays."
              busy={ai.starting && chosen?.model === m.id}
              onAction={(action) => act('builtin', m.id, action)}
            />
          );
        })
      ) : (
        <Alert tone="info">
          Our models don’t run on this kind of computer yet. Use Ollama{CLOUD_AI_OFFERED && ' or a cloud AI'}.
        </Alert>
      )}
      <Ollama ai={ai} inUse={(id) => inUse('ollama', id)} onUse={(id) => act('ollama', id, 'use')} />
    </div>
  );
}

const PULL = 'ollama pull gemma4:e4b-it-qat';

function Ollama({ ai, inUse, onUse }: { ai: AiState; inUse: (id: string) => boolean; onUse: (id: string) => Promise<void> }) {
  const { ollama, chosen } = ai;
  // A model without a size runs on Ollama's servers, not on this computer.
  const models = ollama?.models.filter((m) => CLOUD_AI_OFFERED || m.sizeBytes) ?? [];
  return (
    <Card data-testid="ollama">
      <CardHeader
        titleAs="h3"
        title="Ollama"
        description={
          !ollama
            ? 'Already run models with Ollama? Start it on this computer and they show up here.'
            : !ollama.newEnough
              ? `You have version ${ollama.version}. Update Ollama to 0.31.2 or newer to use it here.`
              : models.length
                ? 'Use a model you already have. Bigger ones write better but are slower.'
                : 'Ollama is running, but has no models yet. Paste this in a terminal to get a good one:'
        }
      />
      {ollama?.newEnough && (
        <CardBody>
          {models.length ? (
            <ul className="grid gap-2">
              {models.map((m) => (
                <li key={m.name} className="flex flex-wrap items-center gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
                  <span className="min-w-0 flex-1 truncate font-mono text-small text-ink">{m.name}</span>
                  <span className="text-small text-ink-3 tabular">{m.sizeBytes ? fmtBytes(m.sizeBytes) : 'Cloud'}</span>
                  {inUse(m.name) ? (
                    <Badge tone="accent">In use</Badge>
                  ) : (
                    <Button
                      size="sm"
                      aria-label={`Use ${m.name}`}
                      loading={ai.starting && chosen?.model === m.name}
                      onClick={() => void onUse(m.name)}
                    >
                      Use
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex flex-wrap items-center gap-2">
              <code className="rounded-sm bg-surface-2 px-2 py-1 font-mono text-small">{PULL}</code>
              <CopyButton value={PULL} />
            </p>
          )}
        </CardBody>
      )}
    </Card>
  );
}
