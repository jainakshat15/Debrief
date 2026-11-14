'use client';

import { useMemo, useState } from 'react';
import NextLink from 'next/link';
import { Pencil, Plus, Users, Video, X } from 'lucide-react';
import {
  Avatar,
  Button,
  CheckboxCard,
  Chip,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  InfoTip,
  Input,
  SearchInput,
  Switch,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { formatDateTime } from '@/lib/dates';
import {
  addMembersAction,
  removeMemberAction,
  renameChatAction,
  setAnnouncementOnlyAction,
  setChatFlagsAction,
} from '../actions';
import { KIND_LABEL } from '../format';
import type { ConversationDetail, NewMessageOptions } from '../server/conversations';
import { ChatIcon, type MessengerAs } from './chat-icon';

export interface ChatInfoProps {
  as: MessengerAs;
  detail: ConversationDetail;
  options: NewMessageOptions;
  timeZone: string;
  onClose: () => void;
  onChanged: (patch?: { archived?: boolean }) => Promise<void>;
}

/** The "Chat details" drawer: name, what the chat belongs to, members, mute, archive (and teacher settings). */
export function ChatInfo({ as, detail, options, timeZone, onClose, onChanged }: ChatInfoProps) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const flags = useAction(setChatFlagsAction);
  const announce = useAction(setAnnouncementOnlyAction);
  const remove = useAction(removeMemberAction);

  return (
    <>
      <div className="flex items-center justify-between border-b border-line py-3 ps-4 pe-3">
        <b className="text-ink">Chat details</b>
        <IconButton label="Close details" icon={<X />} onClick={onClose} />
      </div>
      <div className="grid min-h-0 flex-1 content-start gap-4.5 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <ChatIcon kind={detail.kind} title={detail.title} size="lg" />
          <div className="min-w-0 flex-1">
            <b className="block truncate text-ink">{detail.title}</b>
            <p className="text-small text-ink-3">{KIND_LABEL[detail.kind]} chat</p>
          </div>
        </div>
        {detail.canRename && (
          <Button size="sm" iconLeft={<Pencil aria-hidden />} className="justify-self-start" onClick={() => setRenameOpen(true)}>
            Rename
          </Button>
        )}

        <section className="grid gap-2">
          <span className="eyebrow">{detail.kind === 'direct' ? 'Contact' : 'Belongs to'}</span>
          {detail.kind === 'batch' && detail.batch && (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Chip tone="accent" icon={<Users aria-hidden />}>
                  {detail.batch.name}
                </Chip>
              </div>
              <p className="text-small text-ink-3">Students added to the batch later join this chat automatically.</p>
            </>
          )}
          {detail.kind === 'class' && detail.class && (
            <>
              <p className="text-small">
                <b className="text-ink">{detail.class.title}</b>
                <br />
                <span className="text-ink-3">{formatDateTime(detail.class.startsAt, { timeZone })}</span>
              </p>
              <Button asChild size="sm" iconLeft={<Video aria-hidden />} className="justify-self-start">
                <NextLink href={detail.class.href}>Open class</NextLink>
              </Button>
            </>
          )}
          {detail.kind === 'direct' && detail.contact && (
            <p className="text-small text-ink-2">
              {detail.contact.email}
              <br />
              <span className="text-ink-3">{detail.contact.detail}</span>
            </p>
          )}
          {detail.kind === 'group' && <p className="text-small text-ink-3">A group chat a teacher started.</p>}
        </section>

        <section className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="eyebrow">Members · {detail.members.length}</span>
            {detail.canManageMembers && (
              <Button variant="ghost" size="sm" iconLeft={<Plus aria-hidden />} onClick={() => setAddOpen(true)}>
                Add
              </Button>
            )}
          </div>
          <ul role="list" className="grid gap-2">
            {detail.members.map((m) => (
              <li key={m.userId} className="flex items-center gap-2">
                <Avatar name={m.name} size="sm" decorative />
                <span className="min-w-0 flex-1 truncate text-small text-ink">
                  {m.name}
                  {m.you && <span className="text-ink-3"> (you)</span>}
                </span>
                {m.role === 'teacher' && (
                  <span className="rounded-full bg-info-soft px-1.5 text-[0.62rem] font-bold text-info">Teacher</span>
                )}
                {detail.canManageMembers && !m.you && (
                  <IconButton
                    label={`Remove ${m.name}`}
                    icon={<X />}
                    size="sm"
                    onClick={async () => {
                      const r = await remove.execute({ conversationId: detail.id, userId: m.userId });
                      if (r.ok) {
                        toast.success('Removed from the chat');
                        await onChanged();
                      }
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="grid gap-3">
          <span className="eyebrow">Settings</span>
          <Switch
            label="Mute"
            description="New messages won’t add to your unread count."
            checked={detail.muted}
            disabled={flags.isPending}
            onCheckedChange={async (muted) => {
              const r = await flags.execute({ as, conversationId: detail.id, muted });
              if (r.ok) {
                toast.success(muted ? 'Chat muted' : 'Chat unmuted');
                await onChanged();
              }
            }}
          />
          {as === 'teacher' && detail.kind === 'batch' && detail.role === 'teacher' && (
            <div className="flex items-start gap-1">
              <Switch
                label="Only teachers can post"
                description="Students can read announcements but not reply here."
                checked={detail.announcementOnly}
                disabled={announce.isPending}
                onCheckedChange={async (on) => {
                  const r = await announce.execute({ conversationId: detail.id, on });
                  if (r.ok) {
                    toast.success(on ? 'Batch chat is now announcements only' : 'Students can reply again');
                    await onChanged();
                  }
                }}
              />
              <InfoTip label="About announcements">
                Use this for a notice board. Students can still message you privately.
              </InfoTip>
            </div>
          )}
          <Button
            size="sm"
            className="justify-self-start"
            loading={flags.isPending}
            onClick={async () => {
              const archived = !detail.archived;
              const r = await flags.execute({ as, conversationId: detail.id, archived });
              if (r.ok) {
                toast.success(archived ? 'Chat archived' : 'Moved back to chats');
                await onChanged({ archived });
              }
            }}
          >
            {detail.archived ? 'Move back to chats' : 'Archive chat'}
          </Button>
        </section>
      </div>

      {detail.canRename && (
        <RenameDialog open={renameOpen} onOpenChange={setRenameOpen} detail={detail} onDone={onChanged} />
      )}
      {detail.canManageMembers && options.kind === 'teacher' && (
        <AddPeopleDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          detail={detail}
          students={options.students}
          onDone={onChanged}
        />
      )}
    </>
  );
}

function RenameDialog({
  open,
  onOpenChange,
  detail,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ConversationDetail;
  onDone: () => Promise<void>;
}) {
  const [name, setName] = useState(detail.name ?? detail.title);
  const rename = useAction(renameChatAction);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Rename chat</DialogTitle>
          <DialogDescription>
            Everyone in the chat sees the new name. Leave it empty to go back to the default name.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Chat name" error={rename.fieldErrors?.name?.[0]}>
            <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            loading={rename.isPending}
            onClick={async () => {
              const r = await rename.execute({ conversationId: detail.id, name });
              if (r.ok) {
                toast.success(r.data.name ? 'Chat renamed' : 'Default name restored');
                onOpenChange(false);
                await onDone();
              }
            }}
          >
            Save name
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddPeopleDialog({
  open,
  onOpenChange,
  detail,
  students,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ConversationDetail;
  students: Extract<NewMessageOptions, { kind: 'teacher' }>['students'];
  onDone: () => Promise<void>;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const add = useAction(addMembersAction);
  const memberNames = new Set(detail.members.map((m) => m.name));
  const pool = useMemo(
    () =>
      students.filter(
        (s) =>
          s.joined &&
          !memberNames.has(s.name) &&
          (!q.trim() || `${s.name} ${s.batches.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memberNames derives from detail
    [students, q, detail.members],
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Add people</DialogTitle>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <SearchInput value={q} onValueChange={setQ} placeholder="Search students" label="Search students" />
          <div className="grid max-h-[340px] gap-1.5 overflow-y-auto p-0.5">
            {pool.length === 0 ? (
              <p className="text-small text-ink-3">Everyone is already in this chat.</p>
            ) : (
              pool.map((s) => (
                <CheckboxCard
                  key={s.studentId}
                  label={
                    <span className="flex items-center gap-2">
                      <Avatar name={s.name} size="xs" decorative />
                      {s.name}
                    </span>
                  }
                  description={s.batches.join(', ') || 'No batch'}
                  checked={picked.includes(s.studentId)}
                  onCheckedChange={(v) =>
                    setPicked((p) => (v === true ? [...p, s.studentId] : p.filter((x) => x !== s.studentId)))
                  }
                />
              ))
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            iconLeft={<Plus aria-hidden />}
            loading={add.isPending}
            onClick={async () => {
              if (picked.length === 0) {
                toast.warning('Pick at least one student');
                return;
              }
              const r = await add.execute({ conversationId: detail.id, studentIds: picked });
              if (r.ok) {
                toast.success(r.data.added === 1 ? 'Added 1 person' : `Added ${r.data.added} people`);
                setPicked([]);
                onOpenChange(false);
                await onDone();
              }
            }}
          >
            Add to chat
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
