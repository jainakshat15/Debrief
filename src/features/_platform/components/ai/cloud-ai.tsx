'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink, KeyRound } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { CLOUD_PROVIDER_KEYS, cloudProvider, type CloudProviderKey } from '@/lib/ai/cloud';
import { getDesktopApp, tellApp } from '@/lib/desktop/bridge';
import { connectCloudAiAction, removeAiAction, switchAiAction } from '../../actions/ai';
import type { AiConnectionView } from '../../server/ai-connections';

const OTHER = '_other';

/** A model on this computer that is still downloading must not take over later, or stay in memory. */
async function letGoOfLocal() {
  if (!getDesktopApp()) return;
  try {
    const chosen = (await tellApp('app_state')).ai?.chosen;
    if (chosen) await tellApp('ai_action', { runtime: chosen.runtime, id: chosen.model, action: 'stop' });
  } catch {
    // Debrief itself also refuses the late change (connectLocalAi).
  }
}

export function CloudAi({ connections }: { connections: AiConnectionView[] }) {
  const [open, setOpen] = useState<CloudProviderKey | null>(null);
  return (
    <>
      <ul className="grid gap-3 md:grid-cols-2" data-testid="cloud-ai">
        {CLOUD_PROVIDER_KEYS.map((key) => (
          <ProviderCard
            key={key}
            id={key}
            saved={connections.find((c) => c.provider === key) ?? null}
            onSetUp={() => setOpen(key)}
          />
        ))}
      </ul>
      {open && (
        <ConnectDialog
          key={open}
          id={open}
          saved={connections.find((c) => c.provider === open) ?? null}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function ProviderCard({
  id,
  saved,
  onSetUp,
}: {
  id: CloudProviderKey;
  saved: AiConnectionView | null;
  onSetUp: () => void;
}) {
  const p = cloudProvider(id);
  const router = useRouter();
  const [removing, setRemoving] = useState(false);
  const use = useAction(switchAiAction, {
    onSuccess: () => {
      void letGoOfLocal();
      toast.success(`${p.name} is in use`);
      router.refresh();
    },
  });
  const remove = useAction(removeAiAction, { silent: true });
  return (
    <li
      data-testid={`ai-${id}`}
      data-active={saved?.active ?? false}
      className={`flex flex-col gap-2 rounded-md border p-4 ${saved?.active ? 'border-accent bg-accent-soft' : 'border-line bg-surface'}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-h4">{p.name}</h3>
        {saved?.active && <Badge tone="accent">In use</Badge>}
        {saved && !saved.active && <Badge>Key saved</Badge>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {p.tags.map((t) => (
          <Badge key={t} tone={/^Free|^Some free/.test(t) ? 'success' : 'neutral'}>
            {t}
          </Badge>
        ))}
      </div>
      <p className="text-small text-ink-2">{p.summary}</p>
      <p className={`text-small ${saved?.active ? 'text-ink-2' : 'text-ink-3'}`}>
        {saved ? `${saved.modelName}, key ending in ${saved.keyHint ?? '…'}` : p.cost}
      </p>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {!saved ? (
          <Button size="sm" iconLeft={<KeyRound aria-hidden />} onClick={onSetUp} aria-label={`Connect ${p.name}`}>
            Connect
          </Button>
        ) : (
          <>
            {!saved.active && (
              <Button size="sm" variant="primary" loading={use.isPending} onClick={() => void use.execute({ provider: id })}>
                Use this
              </Button>
            )}
            <Button size="sm" onClick={onSetUp} aria-label={`Change ${p.name}`}>
              Change
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRemoving(true)} aria-label={`Remove ${p.name}`}>
              Remove
            </Button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        tone="danger"
        title={`Remove your ${p.name} key?`}
        description={
          saved?.active
            ? 'AI features stop until you set up another AI. What was already made stays.'
            : 'You can add it again any time.'
        }
        confirmLabel="Remove"
        onConfirm={async () => {
          const res = await remove.execute({ provider: id });
          if (!res.ok) throw new Error(res.error.message);
          router.refresh();
        }}
      />
    </li>
  );
}

function ConnectDialog({ id, saved, onClose }: { id: CloudProviderKey; saved: AiConnectionView | null; onClose: () => void }) {
  const p = cloudProvider(id);
  const router = useRouter();
  const listed = p.models.some((m) => m.id === saved?.model);
  const [choice, setChoice] = useState(saved ? (listed ? saved.model : OTHER) : (p.models[0]?.id ?? OTHER));
  const [typed, setTyped] = useState(saved && !listed ? saved.model : '');
  const [apiKey, setApiKey] = useState('');
  const connect = useAction(connectCloudAiAction, {
    onSuccess: () => {
      void letGoOfLocal();
      toast.success(`${p.name} is connected. AI features are on.`);
      router.refresh();
      onClose();
    },
    onError: () => {}, // shown in the form
  });
  const model = choice === OTHER ? typed.trim() : choice;
  const other = connect.error && !connect.fieldErrors?.apiKey && !connect.fieldErrors?.model ? connect.error.message : null;
  return (
    <Dialog open onOpenChange={(o) => !o && !connect.isPending && onClose()}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            void connect.execute({ provider: id, model, apiKey: apiKey || null });
          }}
        >
          <DialogHeader>
            <DialogTitle>{saved ? `Change ${p.name}` : `Connect ${p.name}`}</DialogTitle>
            <DialogDescription>{p.cost}.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {!saved && (
              <ol className="grid list-decimal gap-1 pl-5 text-small text-ink-2">
                {p.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
            <Button asChild size="sm" className="justify-self-start" iconLeft={<ExternalLink aria-hidden />}>
              <a href={p.keyUrl} target="_blank" rel="noreferrer">
                Get a key from {p.name}
              </a>
            </Button>
            <Field
              label="Your key"
              required={!saved}
              hint={saved ? `Leave empty to keep the key ending in ${saved.keyHint ?? '…'}.` : 'Kept encrypted. Nobody can read it back, not even you.'}
              error={connect.fieldErrors?.apiKey?.[0] ?? other}
            >
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoFocus
              />
            </Field>
            <Field label="Model" hint={p.models.find((m) => m.id === choice)?.note}>
              <Select
                value={choice}
                onValueChange={setChoice}
                options={[
                  ...p.models.map((m) => ({ value: m.id, label: m.name })),
                  { value: OTHER, label: 'Another model' },
                ]}
              />
            </Field>
            {choice === OTHER && (
              <Field
                label="Name of the model"
                hint={`Exactly as ${p.name} writes it, for example ${p.models[0]?.id ?? ''}.`}
                error={connect.fieldErrors?.model?.[0]}
              >
                <Input value={typed} spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
              </Field>
            )}
            <p className="text-small text-ink-3">{p.privacy}</p>
          </DialogBody>
          <DialogFooter>
            <Button onClick={onClose} disabled={connect.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={connect.isPending} disabled={!model || (!saved && !apiKey.trim())}>
              {connect.isPending ? 'Checking the key' : saved ? 'Save' : 'Connect'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
