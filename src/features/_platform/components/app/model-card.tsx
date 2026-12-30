'use client';

import { useState, type ReactNode } from 'react';
import { Cpu, Download, Pause, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, ConfirmDialog, IconButton, ProgressBar } from '@/components/ui';
import { fmtBytes, type AppModel } from '@/lib/desktop/bridge';

const FIT: Record<AppModel['fit'], { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  good: { tone: 'success', text: 'Runs well on this computer' },
  slow: { tone: 'warning', text: 'Works, but slowly here' },
  too_big: { tone: 'danger', text: 'Needs more memory than this computer has' },
};

export interface ModelCardProps {
  model: Pick<AppModel, 'id' | 'name' | 'summary' | 'tags' | 'sizeBytes' | 'fit' | 'suggested' | 'inUse' | 'status' | 'message' | 'doneBytes'>;
  /** Size, languages, what it was made for. */
  facts: string[];
  /** It is being started. */
  busy?: boolean;
  onAction: (action: 'download' | 'pause' | 'use' | 'delete') => Promise<void>;
  /** What stays when the model is deleted. */
  keeps: string;
}

/** One model that runs on this computer: what it is good at, whether it fits here, and getting or using it. */
export function ModelCard({ model: m, facts, busy = false, onAction: act, keeps }: ModelCardProps) {
  const [deleting, setDeleting] = useState(false);
  const loading = m.status === 'downloading' || m.status === 'waiting';
  const buttons: ReactNode = loading ? (
    <Button size="sm" iconLeft={<Pause aria-hidden />} onClick={() => void act('pause')}>
      Pause
    </Button>
  ) : m.status === 'ready' ? (
    !m.inUse && (
      <Button size="sm" loading={busy} onClick={() => void act('use')}>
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
        {facts.map((f) => (
          <span key={f}>{f}</span>
        ))}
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
        description={`Frees ${fmtBytes(m.doneBytes || m.sizeBytes)}. You can download it again later. ${keeps}`}
        confirmLabel="Delete"
        onConfirm={() => act('delete')}
      />
    </section>
  );
}

