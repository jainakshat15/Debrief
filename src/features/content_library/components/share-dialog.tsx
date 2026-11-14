'use client';

import { Send, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Checkbox,
  Combobox,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Fieldset,
  Textarea,
  DateTimePicker,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { shareAction, unshareAction } from '../actions';
import type { BatchDTO } from './types';
import { formatShortDate } from './types';

export interface ExistingShareDTO {
  id: string;
  label: string;
  audienceKind: 'batch' | 'student';
  opensAt: string | null;
  dueAt: string | null;
}

export interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemIds: string[];
  /** "Graphs check-in" or "3 items". */
  title: string;
  batches: BatchDTO[];
  classId?: string | null;
  isQuiz?: boolean;
  existing?: ExistingShareDTO[];
}

/** Share items with whole batches and/or individual students, with optional open and close dates. */
export function ShareDialog({
  open,
  onOpenChange,
  itemIds,
  title,
  batches,
  classId,
  isQuiz,
  existing = [],
}: ShareDialogProps) {
  const router = useRouter();
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [opensAt, setOpensAt] = useState<Date | null>(null);
  const [dueAt, setDueAt] = useState<Date | null>(null);
  const [message, setMessage] = useState('');
  const share = useAction(shareAction, {
    onSuccess: (data) => {
      toast.success(
        data.students
          ? `Shared with ${data.students} student${data.students === 1 ? '' : 's'}`
          : 'Shared. Nobody is in that batch yet.',
      );
      onOpenChange(false);
      setBatchIds([]);
      setStudentIds([]);
      setMessage('');
      router.refresh();
    },
    onError: (e) => toast.error(e.message || 'Couldn’t share'),
  });
  const unshare = useAction(unshareAction, {
    onError: (e) => toast.error(e.message || 'Couldn’t stop sharing'),
  });

  const students = new Map<string, { id: string; name: string; email: string; batch: string }>();
  for (const b of batches)
    for (const s of b.students) if (!students.has(s.id)) students.set(s.id, { ...s, batch: b.name });
  const inPicked = new Set(
    batches.filter((b) => batchIds.includes(b.id)).flatMap((b) => b.students.map((s) => s.id)),
  );
  const reach = new Set([...inPicked, ...studentIds]).size;

  const label = (() => {
    if (batchIds.length === 1 && studentIds.length === 0) {
      return `Share with ${batches.find((b) => b.id === batchIds[0])?.name ?? 'batch'}`;
    }
    if (batchIds.length === 0 && studentIds.length === 1) {
      return `Share with ${students.get(studentIds[0] ?? '')?.name ?? 'student'}`;
    }
    if (batchIds.length + studentIds.length === 0) return 'Share';
    return `Share with ${reach} student${reach === 1 ? '' : 's'}`;
  })();

  const fe = share.fieldErrors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Share “{title}”</DialogTitle>
          <DialogDescription>
            Students see it in their Content{isQuiz ? ' and Quizzes' : ''} and get a notification. Drafts are
            saved as ready when you share them.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-5">
          {batches.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<Users aria-hidden />}
              title="No batches yet"
              description="Create a batch and invite students, then share with them here."
            />
          ) : (
            <>
              <Fieldset legend="Batches" error={fe?.batchIds?.[0]}>
                <div className="grid gap-2 sm:grid-cols-2">
                  {batches.map((b) => (
                    <Checkbox
                      key={b.id}
                      label={b.name}
                      description={`${b.students.length} student${b.students.length === 1 ? '' : 's'}`}
                      checked={batchIds.includes(b.id)}
                      onCheckedChange={(v) =>
                        setBatchIds((cur) => (v === true ? [...cur, b.id] : cur.filter((x) => x !== b.id)))
                      }
                    />
                  ))}
                </div>
              </Fieldset>
              <Field
                label="Or pick students"
                optional
                error={fe?.studentIds?.[0]}
                hint="Only these students get it."
              >
                <Combobox
                  multiple
                  options={[...students.values()].map((s) => ({
                    value: s.id,
                    label: s.name,
                    description: s.batch,
                    group: s.batch,
                  }))}
                  value={studentIds}
                  onValueChange={setStudentIds}
                  placeholder="Search students"
                  emptyMessage="No student matches"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Opens"
                  optional
                  info="Students see it from this time. Leave empty to share now."
                >
                  <DateTimePicker
                    value={opensAt}
                    onValueChange={setOpensAt}
                    dateLabel="Open date"
                    timeLabel="Open time"
                  />
                </Field>
                <Field
                  label={isQuiz ? 'Closes' : 'Due'}
                  optional
                  error={fe?.dueAt?.[0]}
                  info={
                    isQuiz
                      ? 'No new attempts after this time; attempts in progress are submitted.'
                      : 'Shown to students as the due date.'
                  }
                >
                  <DateTimePicker
                    value={dueAt}
                    onValueChange={setDueAt}
                    dateLabel="Close date"
                    timeLabel="Close time"
                  />
                </Field>
              </div>
              <Field label="Message to students" optional>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  minRows={2}
                  maxLength={1_000}
                  placeholder="e.g. Do this before Thursday’s class."
                />
              </Field>
            </>
          )}
          {existing.length ? (
            <section className="grid gap-2" aria-label="Already shared with">
              <span className="eyebrow">Already shared with</span>
              <ul className="grid gap-1.5">
                {existing.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-surface-2 px-3 py-2"
                  >
                    <span className="text-small">
                      <span className="font-semibold text-ink">{s.label}</span>
                      <span className="text-ink-3">
                        {s.dueAt ? ` · ${isQuiz ? 'closes' : 'due'} ${formatShortDate(s.dueAt)}` : ''}
                        {s.opensAt ? ` · opens ${formatShortDate(s.opensAt)}` : ''}
                      </span>
                    </span>
                    <ConfirmDialog
                      trigger={
                        <Button size="sm" variant="danger-ghost">
                          Stop sharing
                        </Button>
                      }
                      tone="danger"
                      title={`Stop sharing with ${s.label}?`}
                      description="They lose access straight away. Their progress and marks are kept."
                      confirmLabel="Stop sharing"
                      onConfirm={async () => {
                        const r = await unshare.execute({ shareId: s.id });
                        if (!r.ok) throw new Error(r.error.message);
                        toast.success(`Stopped sharing with ${s.label}`);
                        router.refresh();
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            iconLeft={<Send aria-hidden />}
            loading={share.isPending}
            disabled={batchIds.length + studentIds.length === 0}
            onClick={() =>
              void share.execute({
                itemIds,
                batchIds,
                studentIds,
                opensAt,
                dueAt,
                message: message.trim() || null,
                classId: classId ?? null,
              })
            }
          >
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
