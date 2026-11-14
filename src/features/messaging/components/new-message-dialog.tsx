'use client';

import { useMemo, useState } from 'react';
import { MessageSquare, Users, Video } from 'lucide-react';
import {
  Avatar,
  Button,
  CheckboxCard,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  RadioGroup,
  RadioGroupItem,
  SearchInput,
  SegmentedControl,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { formatDate } from '@/lib/dates';
import { messageTeacherAction, startChatAction } from '../actions';
import type { NewMessageOptions } from '../server/conversations';

export interface NewMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: NewMessageOptions;
  /** Called with the conversation to open and an optional confirmation toast. */
  onOpened: (conversationId: string, toastLabel?: string) => Promise<void>;
}

type Mode = 'students' | 'batch' | 'class';

/**
 * "New message". Teachers: one student (direct chat), several (group chat with an optional name), a whole batch, or
 * a class. Students: one of their teachers. Existing chats are reused.
 */
export function NewMessageDialog(props: NewMessageDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent size="md">
        {props.options.kind === 'teacher' ? (
          <TeacherNew {...props} options={props.options} />
        ) : (
          <StudentNew {...props} options={props.options} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TeacherNew({
  options,
  onOpenChange,
  onOpened,
}: NewMessageDialogProps & { options: Extract<NewMessageOptions, { kind: 'teacher' }> }) {
  const [mode, setMode] = useState<Mode>('students');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [batchId, setBatchId] = useState(options.batches[0]?.id ?? '');
  const [classId, setClassId] = useState(options.classes[0]?.id ?? '');
  const start = useAction(startChatAction);

  const pool = useMemo(() => {
    const term = q.trim().toLowerCase();
    return options.students.filter((s) => !term || `${s.name} ${s.batches.join(' ')}`.toLowerCase().includes(term));
  }, [options.students, q]);

  const go = async () => {
    if (mode === 'students') {
      if (picked.length === 0) return toast.warning('Pick at least one student');
      const r = await start.execute({ mode, studentIds: picked, name: groupName || undefined });
      if (r.ok) {
        const label = r.data.kind === 'group' ? (groupName ? `“${groupName}” created` : 'Group chat created') : undefined;
        setPicked([]);
        setGroupName('');
        await onOpened(r.data.conversationId, label);
      }
    } else if (mode === 'batch') {
      if (!batchId) return toast.warning('Pick a batch');
      const r = await start.execute({ mode, batchId });
      if (r.ok) await onOpened(r.data.conversationId);
    } else {
      if (!classId) return toast.warning('Pick a class');
      const r = await start.execute({ mode, classId });
      if (r.ok) await onOpened(r.data.conversationId);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New message</DialogTitle>
      </DialogHeader>
      <DialogBody className="grid gap-3">
        <SegmentedControl<Mode>
          aria-label="Who to message"
          value={mode}
          onValueChange={setMode}
          fullWidth
          options={[
            { value: 'students', label: 'Students' },
            { value: 'batch', label: 'Whole batch' },
            { value: 'class', label: 'A class' },
          ]}
        />
        {mode === 'students' && (
          <>
            <p className="text-small text-ink-2">Pick one student for a private chat, or several to start a group chat.</p>
            <SearchInput value={q} onValueChange={setQ} placeholder="Search by name or batch" label="Search students" />
            <div className="grid max-h-[340px] gap-1.5 overflow-y-auto p-0.5" role="group" aria-label="Students">
              {pool.length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={<Users />}
                  title={options.students.length ? 'No students match' : 'No students yet'}
                  description={options.students.length ? 'Try another name.' : 'Add students to a batch first.'}
                />
              ) : (
                pool.map((s) => (
                  <CheckboxCard
                    key={s.studentId}
                    disabled={!s.joined}
                    label={
                      <span className="flex items-center gap-2">
                        <Avatar name={s.name} size="xs" decorative />
                        {s.name}
                      </span>
                    }
                    description={
                      s.joined
                        ? s.batches.join(', ') || 'No batch'
                        : `${s.batches.join(', ')} · hasn’t joined Debrief yet, so they can’t get messages`
                    }
                    checked={picked.includes(s.studentId)}
                    onCheckedChange={(v) =>
                      setPicked((p) => (v === true ? [...p, s.studentId] : p.filter((x) => x !== s.studentId)))
                    }
                  />
                ))
              )}
            </div>
            {picked.length >= 2 && (
              <Field label="Group name" optional>
                <Input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="For example, Mid-term revision"
                  maxLength={60}
                  autoComplete="off"
                />
              </Field>
            )}
          </>
        )}
        {mode === 'batch' && (
          <>
            <p className="text-small text-ink-2">
              Everyone in the batch can read and reply. Students added to the batch later join automatically.
            </p>
            {options.batches.length === 0 ? (
              <EmptyState size="compact" icon={<Users />} title="No batches yet" description="Create a batch first." />
            ) : (
              <RadioGroup value={batchId} onValueChange={setBatchId} aria-label="Batch" variant="card">
                {options.batches.map((b) => (
                  <RadioGroupItem
                    key={b.id}
                    value={b.id}
                    variant="card"
                    label={
                      <span className="flex items-center gap-2">
                        {b.name}
                        {b.chatExists && (
                          <span className="rounded-full bg-surface-2 px-2 text-caption text-ink-2">Chat exists</span>
                        )}
                      </span>
                    }
                    description={`${b.students} student${b.students === 1 ? '' : 's'}`}
                  />
                ))}
              </RadioGroup>
            )}
          </>
        )}
        {mode === 'class' && (
          <>
            <p className="text-small text-ink-2">Everyone on the class list can read and reply.</p>
            {options.classes.length === 0 ? (
              <EmptyState size="compact" icon={<Video />} title="No classes yet" description="Schedule a class first." />
            ) : (
              <RadioGroup value={classId} onValueChange={setClassId} aria-label="Class" variant="card">
                {options.classes.map((c) => (
                  <RadioGroupItem
                    key={c.id}
                    value={c.id}
                    variant="card"
                    label={c.title}
                    description={`${formatDate(c.startsAt)} · ${c.students} students${c.upcoming ? ' · upcoming' : ''}`}
                  />
                ))}
              </RadioGroup>
            )}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="primary" iconLeft={<MessageSquare aria-hidden />} loading={start.isPending} onClick={() => void go()}>
          {mode === 'students' && picked.length >= 2 ? `Start group chat (${picked.length})` : 'Open chat'}
        </Button>
      </DialogFooter>
    </>
  );
}

function StudentNew({
  options,
  onOpenChange,
  onOpened,
}: NewMessageDialogProps & { options: Extract<NewMessageOptions, { kind: 'student' }> }) {
  const key = (t: { teacherId: string; orgId: string }) => `${t.teacherId}|${t.orgId}`;
  const [value, setValue] = useState(options.teachers[0] ? key(options.teachers[0]) : '');
  const start = useAction(messageTeacherAction);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Message a teacher</DialogTitle>
      </DialogHeader>
      <DialogBody className="grid gap-3">
        <p className="text-small text-ink-2">Your message goes only to the teacher you pick.</p>
        {options.teachers.length === 0 ? (
          <EmptyState
            size="compact"
            icon={<Users />}
            title="No teachers to message"
            description="You aren’t in a batch with messages turned on yet."
          />
        ) : (
          <RadioGroup value={value} onValueChange={setValue} aria-label="Teacher" variant="card">
            {options.teachers.map((t) => (
              <RadioGroupItem
                key={key(t)}
                value={key(t)}
                variant="card"
                label={
                  <span className="flex items-center gap-2">
                    <Avatar name={t.name} size="xs" decorative />
                    {t.name}
                  </span>
                }
                description={t.detail}
              />
            ))}
          </RadioGroup>
        )}
      </DialogBody>
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button
          variant="primary"
          iconLeft={<MessageSquare aria-hidden />}
          disabled={!value}
          loading={start.isPending}
          onClick={async () => {
            const t = options.teachers.find((x) => key(x) === value);
            if (!t) return toast.warning('Pick a teacher');
            const r = await start.execute({ teacherId: t.teacherId, orgId: t.orgId });
            if (r.ok) await onOpened(r.data.conversationId);
          }}
        >
          Open chat
        </Button>
      </DialogFooter>
    </>
  );
}
