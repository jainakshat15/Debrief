'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ListTodo, Plus, Users, X } from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  EmptyState,
  IconButton,
  Input,
  Select,
  cn,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { formatDate } from '@/lib/dates';
import { addActionItemAction, deleteActionItemAction, setActionItemDoneAction } from '../actions';
import type { ActionItemsData, ActionItemView } from '../server/action-items';

const EVERYONE = 'everyone';

/** Class tab "Action items" (teacher): own follow-ups on the left, the students' to-dos on the right. */
export function ActionItemsBoard({ data, timeZone }: { data: ActionItemsData; timeZone: string }) {
  const groups = new Map<string, { name: string; items: ActionItemView[] }>();
  for (const it of data.students) {
    const key = it.studentId ?? EVERYONE;
    const g = groups.get(key) ?? { name: it.studentName ?? 'Everyone in the class', items: [] };
    g.items.push(it);
    groups.set(key, g);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === EVERYONE ? -1 : b === EVERYONE ? 1 : 0));
  const sharing =
    data.sharing === 'shared' ? (
      <Badge tone="success" icon={<Check aria-hidden />}>
        Shared with {data.sharedWith} student{data.sharedWith === 1 ? '' : 's'}
      </Badge>
    ) : data.sharing === 'section_off' ? (
      <Badge tone="neutral">Not shared: Action items are off for this class</Badge>
    ) : (
      <Badge tone="neutral">Shared when you share the summary</Badge>
    );
  return (
    <div className="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
      <Card>
        <CardHeader
          title="Your follow-ups"
          info="Things to do before the next class. The AI suggests some from the recording; add your own. Students never see these."
          actions={<Badge tone="neutral">Only you see these</Badge>}
        />
        <CardBody className="grid gap-3">
          {data.mine.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<ListTodo aria-hidden />}
              title="No follow-ups yet"
              description="Add one below, like “Share a worked Dijkstra example”."
            />
          ) : (
            <ul className="grid">
              {data.mine.map((it) => (
                <ItemRow key={it.id} item={it} timeZone={timeZone} />
              ))}
            </ul>
          )}
          <AddItem classId={data.classId} audience="teacher" placeholder="Add a follow-up for yourself" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Student action items"
          info="To-dos for students from this class. They see them with the summary once you share it (and keep the Action items section on)."
          actions={sharing}
        />
        <CardBody className="grid gap-4">
          {ordered.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<Users aria-hidden />}
              title="No student action items yet"
              description="Add a to-do for everyone or for one student."
            />
          ) : (
            ordered.map(([key, g]) => (
              <section key={key} aria-label={g.name} className="grid gap-1">
                <h3 className="flex items-center gap-2 text-small font-semibold text-ink">
                  {key === EVERYONE ? (
                    <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-ink-3">
                      <Users aria-hidden className="size-3.5" />
                    </span>
                  ) : (
                    <Avatar name={g.name} size="xs" />
                  )}
                  {g.name}
                </h3>
                <ul className="grid">
                  {g.items.map((it) => (
                    <ItemRow
                      key={it.id}
                      item={it}
                      timeZone={timeZone}
                      extra={data.sharing === 'shared' ? <span className="text-accent-ink">shared</span> : null}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
          <AddItem
            classId={data.classId}
            audience="student"
            placeholder="Add a to-do for students"
            roster={data.roster}
          />
        </CardBody>
      </Card>
    </div>
  );
}

function ItemRow({ item, timeZone, extra }: { item: ActionItemView; timeZone: string; extra?: ReactNode }) {
  const router = useRouter();
  const [done, setDone] = useState(item.done);
  const [busy, setBusy] = useState(false);
  const meta = [
    item.dueAt ? `Due ${formatDate(item.dueAt, { timeZone })}` : null,
    item.source === 'ai' ? 'Suggested by AI' : null,
  ].filter(Boolean);
  return (
    <li className="flex items-start gap-3 border-b border-line py-2.5 last:border-b-0">
      <Checkbox
        aria-label={done ? `Mark “${item.text}” as not done` : `Mark “${item.text}” as done`}
        checked={done}
        disabled={busy}
        className="mt-0.5"
        onCheckedChange={async (v) => {
          const next = v === true;
          setDone(next);
          const res = await setActionItemDoneAction({ id: item.id, done: next });
          if (!res.ok) {
            setDone(!next);
            toast.error(res.error.message);
          }
        }}
      />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className={cn('text-body text-ink', done && 'text-ink-3 line-through')}>{item.text}</span>
        {(meta.length > 0 || extra) && (
          <span className="text-caption text-ink-3">
            {meta.join(' · ')}
            {meta.length > 0 && extra ? ' · ' : null}
            {extra}
          </span>
        )}
      </div>
      <IconButton
        label={`Remove “${item.text}”`}
        icon={<X />}
        variant="ghost"
        size="sm"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          const res = await deleteActionItemAction({ id: item.id });
          setBusy(false);
          if (!res.ok) return void toast.error(res.error.message);
          toast.success('Action item removed');
          router.refresh();
        }}
      />
    </li>
  );
}

function AddItem({
  classId,
  audience,
  placeholder,
  roster,
}: {
  classId: string;
  audience: 'teacher' | 'student';
  placeholder: string;
  roster?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [who, setWho] = useState(EVERYONE);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!text.trim()) return setError('Write the action item first.');
    setBusy(true);
    setError(null);
    const res = await addActionItemAction({
      classId,
      audience,
      text,
      studentId: who === EVERYONE ? null : who,
    }).catch(() => null);
    setBusy(false);
    if (!res) return setError("Couldn't reach Debrief. Try again.");
    if (!res.ok) return setError(res.error.fieldErrors?.text?.[0] ?? res.error.message);
    setText('');
    toast.success(audience === 'teacher' ? 'Follow-up added' : 'Action item added');
    router.refresh();
  }
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <div className="flex gap-2 max-sm:flex-wrap">
        {roster && (
          <div className="w-44 shrink-0 max-sm:w-full">
            <Select
              aria-label="For"
              value={who}
              onValueChange={setWho}
              options={[
                { value: EVERYONE, label: 'Everyone' },
                ...roster.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
        )}
        <Input
          aria-label={placeholder}
          placeholder={placeholder}
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={error ? true : undefined}
          className="min-w-0 flex-1"
        />
        <Button type="submit" iconLeft={<Plus aria-hidden />} loading={busy}>
          Add
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
