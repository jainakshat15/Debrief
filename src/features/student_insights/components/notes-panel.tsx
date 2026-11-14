'use client';

import { useState } from 'react';
import { Lock, Pencil, Pin, PinOff, Target, Trash2, Video } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  EmptyState,
  Field,
  Link,
  Select,
  Stack,
  Textarea,
  Tooltip,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { addNoteAction, deleteNoteAction, updateNoteAction } from '../actions';

export interface NoteView {
  id: string;
  text: string;
  pinned: boolean;
  when: string;
  edited: boolean;
  classId: string | null;
  classTitle: string | null;
}

export interface ClassOption {
  value: string;
  label: string;
}

const NONE = 'none';

function ClassSelect({
  value,
  onChange,
  options,
  id,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  options: ClassOption[];
  id?: string;
}) {
  return (
    <Select
      id={id}
      aria-label="Link to a class"
      value={value ?? NONE}
      onValueChange={(v) => onChange(v === NONE ? null : v)}
      options={[{ value: NONE, label: 'Not about a class' }, ...options]}
    />
  );
}

export function NotesPanel({
  studentId,
  firstName,
  notes,
  classOptions,
}: {
  studentId: string;
  firstName: string;
  notes: NoteView[];
  classOptions: ClassOption[];
}) {
  const [text, setText] = useState('');
  const [classId, setClassId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const add = useAction(addNoteAction, {
    onSuccess: () => {
      setText('');
      setClassId(null);
      setError(null);
      toast.success('Note saved');
    },
    onError: (e) => {
      const fieldError = e.fieldErrors?.text?.[0];
      if (fieldError) setError(fieldError);
      else toast.error(e.message);
    },
  });

  function save() {
    if (!text.trim()) {
      setError('Write something first.');
      return;
    }
    void add.execute({ studentId, text, classId });
  }

  return (
    <Card>
      <CardHeader
        title="Private notes"
        actions={
          <Tooltip content="Students and other teachers never see these">
            <span tabIndex={0} className="rounded-full focus-visible:focus-ring">
              <Chip icon={<Lock />}>Only you</Chip>
            </span>
          </Tooltip>
        }
      />
      <CardBody>
        <Stack gap="md">
          <Stack gap="sm">
            <Field label="New note" hideLabel error={error ?? undefined}>
              <Textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={`Write a note about ${firstName}. Only you will see it.`}
                maxLength={5000}
                minRows={3}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              {classOptions.length > 0 && (
                <div className="min-w-0 flex-[1_1_180px]">
                  <ClassSelect value={classId} onChange={setClassId} options={classOptions} />
                </div>
              )}
              <Button variant="primary" onClick={save} loading={add.isPending}>
                Save note
              </Button>
            </div>
          </Stack>
          {notes.length === 0 ? (
            <EmptyState
              size="compact"
              title="No notes yet."
              description="Jot down what you notice in class, parent calls or what to try next."
            />
          ) : (
            <ul className="grid gap-3" aria-label="Notes">
              {notes.map((n) => (
                <NoteItem key={n.id} note={n} classOptions={classOptions} />
              ))}
            </ul>
          )}
        </Stack>
      </CardBody>
    </Card>
  );
}

function NoteItem({ note, classOptions }: { note: NoteView; classOptions: ClassOption[] }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [text, setText] = useState(note.text);
  const [classId, setClassId] = useState<string | null>(note.classId);
  const [error, setError] = useState<string | null>(null);
  const update = useAction(updateNoteAction);
  const remove = useAction(deleteNoteAction, { onSuccess: () => toast.success('Note deleted') });

  async function togglePin() {
    const res = await update.execute({ noteId: note.id, pinned: !note.pinned });
    if (res.ok) toast.success(note.pinned ? 'Note unpinned' : 'Note pinned');
  }

  async function saveEdit() {
    if (!text.trim()) {
      setError('A note can’t be empty. Delete it instead.');
      toast.warning('A note can’t be empty. Delete it instead.');
      return;
    }
    const res = await update.execute({ noteId: note.id, text, classId });
    if (res.ok) {
      toast.success('Note updated');
      setMode('view');
    } else if (res.error.fieldErrors?.text?.[0]) {
      setError(res.error.fieldErrors.text[0]);
    }
  }

  return (
    <li className="grid gap-2 rounded-md border border-line bg-surface p-3">
      {note.pinned && (
        <Badge tone="accent" icon={<Target />} className="justify-self-start">
          Pinned
        </Badge>
      )}
      {mode === 'edit' ? (
        <Stack gap="sm">
          <Field label="Edit note" hideLabel error={error ?? undefined}>
            <Textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              maxLength={5000}
              minRows={3}
            />
          </Field>
          {classOptions.length > 0 && <ClassSelect value={classId} onChange={setClassId} options={classOptions} />}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={saveEdit} loading={update.isPending}>
              Save
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setMode('view');
                setText(note.text);
                setClassId(note.classId);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </Stack>
      ) : (
        <p className="whitespace-pre-wrap break-words text-body text-ink">{note.text}</p>
      )}
      <p className="flex flex-wrap items-center gap-x-1.5 text-caption text-ink-3">
        <span>{note.when}</span>
        {note.edited && <span>· edited</span>}
        {note.classId && note.classTitle && (
          <>
            <span>·</span>
            <Video aria-hidden className="size-3.5" />
            <Link href={`/teach/classes/${note.classId}`} variant="muted">
              {note.classTitle}
            </Link>
          </>
        )}
      </p>
      {mode === 'delete' ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm delete">
          <span className="text-small font-semibold text-ink">Delete this note?</span>
          <Button
            size="sm"
            variant="danger"
            loading={remove.isPending}
            onClick={() => void remove.execute({ noteId: note.id })}
          >
            Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('view')}>
            Keep
          </Button>
        </div>
      ) : (
        mode === 'view' && (
          <div className="flex flex-wrap gap-1">
            <Tooltip content={note.pinned ? 'Stop keeping this note at the top' : 'Keep this note at the top'}>
              <Button
                size="sm"
                variant="ghost"
                iconLeft={note.pinned ? <PinOff /> : <Pin />}
                onClick={togglePin}
                loading={update.isPending}
              >
                {note.pinned ? 'Unpin' : 'Pin'}
              </Button>
            </Tooltip>
            <Button size="sm" variant="ghost" iconLeft={<Pencil />} onClick={() => setMode('edit')}>
              Edit
            </Button>
            <Button size="sm" variant="danger-ghost" iconLeft={<Trash2 />} onClick={() => setMode('delete')}>
              Delete
            </Button>
          </div>
        )
      )}
    </li>
  );
}
