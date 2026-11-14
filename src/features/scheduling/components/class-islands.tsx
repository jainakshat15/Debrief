'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, Video, X } from 'lucide-react';
import {
  Button,
  Combobox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { formatRelative, formatTime } from '@/lib/dates';
import { inviteMoreAction, rsvpAction } from '../actions';
import { JOIN_EARLY_MIN } from '../lib/status';

/** "Invite more" on the Details tab. */
export function InviteMoreButton({
  classId,
  students,
}: {
  classId: string;
  students: { id: string; name: string; email: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const router = useRouter();
  if (students.length === 0) return null;
  async function send() {
    if (ids.length === 0) return setError('Pick at least one student.');
    setPending(true);
    const r = await inviteMoreAction({ classId, studentIds: ids }).catch(() => null);
    setPending(false);
    if (!r) return toast.error("Couldn't reach Debrief. Try again.");
    if (!r.ok) return setError(r.error.fieldErrors?.studentIds?.[0] ?? r.error.message);
    toast.success(`${r.data.invited} calendar invite${r.data.invited === 1 ? '' : 's'} sent`);
    setOpen(false);
    setIds([]);
    router.refresh();
  }
  return (
    <>
      <Button size="sm" iconLeft={<Plus aria-hidden />} onClick={() => setOpen(true)}>
        Invite more
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Invite more students</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <Field label="Students" error={error}>
              <Combobox
                multiple
                options={students.map((s) => ({ value: s.id, label: s.name, description: s.email }))}
                value={ids}
                onValueChange={(v) => {
                  setIds(v);
                  setError(undefined);
                }}
                placeholder="Choose students…"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={pending} onClick={() => void send()}>
              Send invites
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// A shared 30-second clock (null on the server and during hydration, so the markup matches).
let clockNow = Date.now();
function subscribeClock(onChange: () => void) {
  clockNow = Date.now();
  const id = setInterval(() => {
    clockNow = Date.now();
    onChange();
  }, 30_000);
  return () => clearInterval(id);
}
function useNow(): number | null {
  return useSyncExternalStore(
    subscribeClock,
    () => clockNow,
    () => null,
  );
}

/** Join button for students: enabled from 10 minutes before the start until the class ends. */
export function JoinButton({
  meetingUrl,
  startsAt,
  durationMin,
  timeZone,
  fullWidth,
}: {
  meetingUrl: string | null;
  startsAt: Date;
  durationMin: number;
  timeZone: string;
  fullWidth?: boolean;
}) {
  const now = useNow();
  const opens = startsAt.getTime() - JOIN_EARLY_MIN * 60_000;
  const ends = startsAt.getTime() + durationMin * 60_000;
  if (!meetingUrl)
    return <p className="text-small text-ink-3">Your teacher hasn&apos;t added a meeting link yet.</p>;
  if (now !== null && now >= ends) return null;
  const open = now !== null && now >= opens;
  return (
    <div className="grid gap-1">
      {open ? (
        <Button asChild variant="primary" iconLeft={<Video aria-hidden />} fullWidth={fullWidth}>
          <a href={meetingUrl} target="_blank" rel="noopener noreferrer">
            Join class
          </a>
        </Button>
      ) : (
        <Button variant="primary" iconLeft={<Video aria-hidden />} disabled fullWidth={fullWidth}>
          Join class
        </Button>
      )}
      <span className="text-caption text-ink-3">
        {open
          ? `Started or starting at ${formatTime(startsAt, { timeZone })}`
          : `Opens ${JOIN_EARLY_MIN} min before the start${now !== null ? ` (${formatRelative(opens, now)})` : ''}`}
      </span>
    </div>
  );
}

/** Student RSVP: "Going" / "Can't make it". */
export function RsvpButtons({
  classId,
  value,
}: {
  classId: string;
  value: 'pending' | 'accepted' | 'declined' | null;
}) {
  const [current, setCurrent] = useState(value);
  const [pending, setPending] = useState<'accepted' | 'declined' | null>(null);
  async function answer(response: 'accepted' | 'declined') {
    setPending(response);
    const r = await rsvpAction({ classId, response }).catch(() => null);
    setPending(null);
    if (!r || !r.ok) return toast.error(r && !r.ok ? r.error.message : "Couldn't reach Debrief. Try again.");
    setCurrent(response);
    toast.success(
      response === 'accepted'
        ? "Thanks — your teacher knows you're coming"
        : 'Your teacher knows you can’t make it',
    );
  }
  return (
    <div className="grid gap-2">
      <span className="text-small font-semibold text-ink">Are you coming?</span>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Are you coming?">
        <Button
          size="sm"
          variant={current === 'accepted' ? 'primary' : 'secondary'}
          aria-pressed={current === 'accepted'}
          loading={pending === 'accepted'}
          iconLeft={<Check aria-hidden />}
          onClick={() => void answer('accepted')}
        >
          Going
        </Button>
        <Button
          size="sm"
          variant={current === 'declined' ? 'danger' : 'secondary'}
          aria-pressed={current === 'declined'}
          loading={pending === 'declined'}
          iconLeft={<X aria-hidden />}
          onClick={() => void answer('declined')}
        >
          Can&apos;t make it
        </Button>
      </div>
    </div>
  );
}
