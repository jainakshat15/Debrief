'use client';

import { useState } from 'react';
import { Check, CircleDashed, ListChecks, Pencil, Sparkles, X } from 'lucide-react';
import { Button, Spinner, cn } from '@/components/ui';
import type { ActionView } from '../lib/types';
import { ActionEditForm } from './action-edit-form';

export interface ActionHandlers {
  onDo: (action: ActionView) => void;
  onCancel: (action: ActionView) => void;
  onSaved: (view: ActionView) => void;
  onOpen: (href: string) => void;
  busy: ReadonlySet<string>;
}

function Details({ action }: { action: ActionView }) {
  return (
    <>
      <p className="text-small font-semibold text-ink">{action.summary}</p>
      {action.details.length > 0 && (
        <dl className="grid gap-0.5 text-small">
          {action.details.map((d, i) => (
            <div key={`${d.label}-${i}`} className="flex flex-wrap gap-x-1.5">
              <dt className="text-ink-3">{d.label}:</dt>
              <dd className={cn('min-w-0', d.warn ? 'font-semibold text-warning' : 'text-ink-2')}>
                {d.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {action.status === 'proposed' && action.error && (
        <p className="text-small font-semibold text-warning" role="status">
          Not done yet: {action.error} Use Change to fix it, then Do it again.
        </p>
      )}
    </>
  );
}

function StateLine({ action, onOpen }: { action: ActionView; onOpen: (href: string) => void }) {
  switch (action.status) {
    case 'confirmed':
      return (
        <span className="inline-flex items-center gap-1.5 text-small text-ink-2">
          <Spinner size="sm" label={null} /> Working on it…
        </span>
      );
    case 'done':
      return (
        <span className="inline-flex flex-wrap items-center gap-2 text-small font-semibold text-accent-ink">
          <Check aria-hidden className="size-3.5" /> Done
          {action.link && (
            <Button variant="link" size="sm" onClick={() => onOpen(action.link!)}>
              Open
            </Button>
          )}
        </span>
      );
    case 'cancelled':
      return <span className="text-small text-ink-3">Cancelled · nothing changed</span>;
    case 'failed':
      return (
        <span className="inline-flex items-start gap-1.5 text-small text-danger">
          <X aria-hidden className="mt-0.5 size-3.5 shrink-0" /> Not done:{' '}
          {action.error ?? 'it could not be done.'}
        </span>
      );
    default:
      return null;
  }
}

function Buttons({
  action,
  handlers,
  editing,
  setEditing,
}: {
  action: ActionView;
  handlers: ActionHandlers;
  editing: boolean;
  setEditing: (v: boolean) => void;
}) {
  const busy = handlers.busy.has(action.id);
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button
        size="sm"
        variant="primary"
        iconLeft={<Check aria-hidden />}
        loading={busy}
        onClick={() => handlers.onDo(action)}
        disabled={editing}
      >
        Do it
      </Button>
      {action.fields.length > 0 && (
        <Button
          size="sm"
          iconLeft={<Pencil aria-hidden />}
          onClick={() => setEditing(!editing)}
          disabled={busy}
          aria-expanded={editing}
        >
          Change
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => handlers.onCancel(action)} disabled={busy || editing}>
        Cancel
      </Button>
    </div>
  );
}

/** One proposed action: what will happen, then Do it / Change / Cancel. */
export function ActionCard({ action, handlers }: { action: ActionView; handlers: ActionHandlers }) {
  const [editing, setEditing] = useState(false);
  const open = action.status === 'proposed';
  return (
    <section
      aria-label={action.title}
      data-status={action.status}
      className={cn(
        'mt-2.5 overflow-hidden rounded-md border bg-surface',
        open ? 'border-accent' : action.status === 'done' ? 'border-line' : 'border-line-strong opacity-90',
      )}
    >
      <header
        className={cn(
          'flex items-center gap-2 px-2.5 py-2 text-small',
          open || action.status === 'done' ? 'bg-accent-soft text-accent-ink' : 'bg-surface-2 text-ink-3',
        )}
      >
        <Sparkles aria-hidden className="size-4 shrink-0" />
        <b className="font-display text-ink">{action.title}</b>
      </header>
      <div className="grid gap-1.5 px-2.5 py-2">
        <Details action={action} />
      </div>
      {open && editing ? (
        <ActionEditForm
          action={action}
          onCancel={() => setEditing(false)}
          onSaved={(view) => {
            setEditing(false);
            handlers.onSaved(view);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-2.5 py-2">
          {open ? (
            <Buttons action={action} handlers={handlers} editing={editing} setEditing={setEditing} />
          ) : (
            <StateLine action={action} onOpen={handlers.onOpen} />
          )}
        </div>
      )}
    </section>
  );
}

function StepIcon({ status }: { status: ActionView['status'] }) {
  if (status === 'done') return <Check aria-hidden className="size-4 text-accent-ink" />;
  if (status === 'confirmed') return <Spinner size="sm" label={null} />;
  if (status === 'cancelled' || status === 'failed') return <X aria-hidden className="size-4 text-ink-3" />;
  return <CircleDashed aria-hidden className="size-4 text-ink-3" />;
}

const STEP_WORD: Record<ActionView['status'], string> = {
  proposed: 'To do',
  confirmed: 'Running',
  done: 'Done',
  cancelled: 'Skipped',
  failed: 'Not done',
};

/** Several proposals from one answer: a checklist the teacher approves step by step (or all at once). */
export function PlanCard({
  actions,
  handlers,
  onDoAll,
  onCancelAll,
}: {
  actions: ActionView[];
  handlers: ActionHandlers;
  onDoAll: () => void;
  onCancelAll: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const open = actions.filter((a) => a.status === 'proposed');
  const done = actions.filter((a) => a.status === 'done').length;
  const anyBusy = actions.some((a) => handlers.busy.has(a.id) || a.status === 'confirmed');
  return (
    <section
      aria-label={`Plan with ${actions.length} steps`}
      className={cn(
        'mt-2.5 overflow-hidden rounded-md border bg-surface',
        open.length ? 'border-accent' : 'border-line',
      )}
    >
      <header className="flex items-center gap-2 bg-accent-soft px-2.5 py-2 text-small text-accent-ink">
        <ListChecks aria-hidden className="size-4 shrink-0" />
        <b className="font-display text-ink">Plan · {actions.length} steps</b>
        <span className="ml-auto text-caption text-ink-2">
          {done} of {actions.length} done
        </span>
      </header>
      <ol className="grid divide-y divide-line">
        {actions.map((a, i) => (
          <li key={a.id} className="grid gap-1.5 px-2.5 py-2" data-status={a.status}>
            <div className="flex items-start gap-2">
              <span className="mt-0.5 grid size-4 place-items-center">
                <StepIcon status={a.status} />
              </span>
              <div className="grid min-w-0 flex-1 gap-1">
                <span className="text-caption text-ink-3">
                  Step {i + 1} · {STEP_WORD[a.status]}
                </span>
                <Details action={a} />
                {a.status === 'failed' && <p className="text-small text-danger">{a.error}</p>}
                {a.status === 'done' && a.link && (
                  <Button
                    variant="link"
                    size="sm"
                    className="justify-self-start"
                    onClick={() => handlers.onOpen(a.link!)}
                  >
                    Open
                  </Button>
                )}
              </div>
            </div>
            {a.status === 'proposed' &&
              (editingId === a.id ? (
                <div className="-mx-2.5">
                  <ActionEditForm
                    action={a}
                    onCancel={() => setEditingId(null)}
                    onSaved={(view) => {
                      setEditingId(null);
                      handlers.onSaved(view);
                    }}
                  />
                </div>
              ) : (
                <div className="pl-6">
                  <Buttons
                    action={a}
                    handlers={handlers}
                    editing={false}
                    setEditing={(v) => setEditingId(v ? a.id : null)}
                  />
                </div>
              ))}
          </li>
        ))}
      </ol>
      {open.length > 1 && (
        <footer className="flex flex-wrap gap-1.5 border-t border-line px-2.5 py-2">
          <Button
            size="sm"
            variant="primary"
            iconLeft={<Check aria-hidden />}
            onClick={onDoAll}
            loading={anyBusy}
          >
            Do all {open.length}
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancelAll} disabled={anyBusy}>
            Cancel the rest
          </Button>
        </footer>
      )}
    </section>
  );
}
