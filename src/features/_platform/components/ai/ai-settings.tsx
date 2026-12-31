'use client';

import { useRouter } from 'next/navigation';
import { Cloud, Laptop, Sparkles } from 'lucide-react';
import { Alert, Badge, Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { CLOUD_AI_OFFERED, isCloudProvider, cloudProvider } from '@/lib/ai/cloud';
import { getDesktopApp, tellApp } from '@/lib/desktop/bridge';
import type { Llm } from '@/lib/desktop/llm-fit';
import { switchAiAction } from '../../actions/ai';
import type { AiConnectionView } from '../../server/ai-connections';
import { CloudAi } from './cloud-ai';
import { LaptopMap } from './laptop-map';
import { LocalAi } from './local-ai';

const FEATURES = 'class summaries, study material, quiz questions, syllabus help and the assistant';

/** Settings → AI. Nothing AI works until one of these is set up; then all of it does. */
export function AiSettings({
  connections,
  platform,
  llms,
}: {
  connections: AiConnectionView[];
  /** Debrief runs AI for this teacher already. */
  platform: boolean;
  llms: readonly Llm[];
}) {
  const active = connections.find((c) => c.active) ?? null;
  return (
    <div className="grid max-w-[960px] gap-8">
      <Status active={active} platform={platform} />
      <section className="grid gap-3" aria-labelledby="ai-local">
        <Heading id="ai-local" icon={<Laptop />} title="On your computer" badge="Free">
          The AI runs on your own laptop, in the Debrief app. No account, no key, and nothing goes to an AI company.
        </Heading>
        <LocalAi connection={connections.find((c) => c.provider === 'local') ?? null} llms={llms} />
        <LaptopMap llms={llms} />
      </section>
      {CLOUD_AI_OFFERED && (
        <section className="grid gap-3" aria-labelledby="ai-cloud">
          <Heading id="ai-cloud" icon={<Cloud />} title="With your own key">
            Faster, and works from any device. You pay the company directly, and several have a free plan. Class text is
            sent to the company you choose.
          </Heading>
          <CloudAi connections={connections} />
        </section>
      )}
    </div>
  );
}

function Heading({
  id,
  icon,
  title,
  badge,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <header className="grid gap-1">
      <h2 id={id} className="flex items-center gap-2 text-h3 [&_svg]:size-5 [&_svg]:text-accent-ink">
        <span aria-hidden>{icon}</span>
        {title}
        {badge && <Badge tone="success">{badge}</Badge>}
      </h2>
      <p className="max-w-[70ch] text-small text-ink-2">{children}</p>
    </header>
  );
}

function Status({ active, platform }: { active: AiConnectionView | null; platform: boolean }) {
  const router = useRouter();
  const stop = useAction(switchAiAction, {
    onSuccess: () => {
      toast.success('Your AI is off');
      router.refresh();
    },
  });
  if (!active)
    return platform ? (
      <Alert tone="info" title="AI is included for you">
        You don’t need to set anything up. You can still connect your own below; it is then used instead.
      </Alert>
    ) : (
      <Alert tone="info" icon={<Sparkles />} title="AI is off">
        {CLOUD_AI_OFFERED ? 'Set up one of the two ways below' : 'Set it up below'}, and everything that uses AI switches on: {FEATURES}.
      </Alert>
    );
  const local = active.provider === 'local';
  const where = local
    ? 'on your computer'
    : isCloudProvider(active.provider)
      ? `through ${cloudProvider(active.provider).name}`
      : '';
  const turnOff = (
    <Button
      size="sm"
      loading={stop.isPending}
      onClick={() => {
        if (local && getDesktopApp())
          void tellApp('ai_action', { runtime: active.runtime ?? 'builtin', id: active.model, action: 'stop' }).catch(() => {});
        void stop.execute({ provider: null });
      }}
    >
      Turn off
    </Button>
  );
  if (active.problem)
    return (
      <Alert tone="danger" title="Your AI needs attention" action={turnOff}>
        {active.problem}
      </Alert>
    );
  if (local && !active.appOpen)
    return (
      <Alert tone="warning" title={`${active.modelName} is waiting for your computer`} action={turnOff}>
        Your AI only works while the Debrief app is open on the computer that has the model. Open it there; work that is
        waiting goes on by itself.
      </Alert>
    );
  return (
    <Alert tone="success" title="AI is on" action={turnOff}>
      {active.modelName} answers {where}.
    </Alert>
  );
}
