'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, CalendarPlus, MoreHorizontal, Pencil, Play, XCircle } from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  IconButton,
  Input,
  RadioGroup,
  Select,
  Textarea,
  TimePicker,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SubjectChapterPicker, TopicPicker, type PickerSubject } from '@/features/syllabus/client';
import { aiHelpersOn } from '@/lib/features/catalog';
import { useFeatures } from '@/lib/features/client';
import { cancelClassAction, rescheduleClassAction, startClassNowAction, updateClassAction } from '../actions';
import { DURATION_OPTIONS } from '../schemas';
import { dateFromKey, keyFromDate } from './date-keys';

export interface ClassActionsData {
  id: string;
  title: string;
  description: string | null;
  meetingUrl: string | null;
  aiContext: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  /** Wall-clock date/time in the class zone. */
  date: string;
  time: string;
  durationMin: number;
  timeZone: string;
  upcoming: boolean;
  inSeries: boolean;
  googleCalendarUrl: string | null;
  /** Upcoming and not started yet: "Start class now" moves the start to now. */
  canStartNow: boolean;
  /** The recording bot would join when started (recording on, bot-recorded, a link a bot can join). */
  botWillJoin: boolean;
}

type Errors = Record<string, string | undefined>;
const errorsOf = (fe: Record<string, string[]> | undefined): Errors =>
  Object.fromEntries(Object.entries(fe ?? {}).map(([k, v]) => [k, v[0]]));

/** Header actions on a teacher's class page: open in Google Calendar, reschedule, edit details, cancel. */
export function ClassActions({
  data,
  subjects,
}: {
  data: ClassActionsData;
  subjects: PickerSubject[] | null;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [notifyOnStart, setNotifyOnStart] = useState(true);
  const [scope, setScope] = useState<'one' | 'following'>('one');
  const [notifyOnCancel, setNotifyOnCancel] = useState(true);
  const router = useRouter();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {data.upcoming && data.googleCalendarUrl && (
        <Button asChild iconLeft={<CalendarPlus aria-hidden />}>
          <a href={data.googleCalendarUrl} target="_blank" rel="noopener noreferrer">
            Open in Google Calendar
          </a>
        </Button>
      )}
      {data.upcoming && (
        <Button
          variant={data.canStartNow ? 'secondary' : 'primary'}
          iconLeft={<CalendarClock aria-hidden />}
          onClick={() => setMoveOpen(true)}
        >
          Reschedule
        </Button>
      )}
      {data.canStartNow && (
        <Button variant="primary" iconLeft={<Play aria-hidden />} onClick={() => setStartOpen(true)}>
          Start class now
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More actions" icon={<MoreHorizontal />} variant="secondary" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem icon={<Pencil />} onSelect={() => setEditOpen(true)}>
            Edit class details
          </DropdownMenuItem>
          {data.upcoming && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" icon={<XCircle />} onSelect={() => setCancelOpen(true)}>
                Cancel class
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <EditDialog open={editOpen} onOpenChange={setEditOpen} data={data} subjects={subjects} />
      <RescheduleDialog open={moveOpen} onOpenChange={setMoveOpen} data={data} />
      <ConfirmDialog
        open={startOpen}
        onOpenChange={setStartOpen}
        title={`Start “${data.title}” now?`}
        description={
          <span className="grid gap-3">
            <span>
              The class moves to now and keeps its length.{' '}
              {data.botWillJoin
                ? 'The recording bot joins the meeting straight away.'
                : 'Nothing is recorded automatically for this class.'}
            </span>
            <Checkbox
              label="Tell the invited students it’s starting"
              checked={notifyOnStart}
              onCheckedChange={(v) => setNotifyOnStart(v === true)}
            />
          </span>
        }
        confirmLabel="Start class now"
        cancelLabel="Not yet"
        onConfirm={async () => {
          const r = await startClassNowAction({ classId: data.id, notifyStudents: notifyOnStart });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(r.data.botRequested ? 'Class started. The bot is joining.' : 'Class started.');
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        tone="danger"
        title={`Cancel “${data.title}”?`}
        description={
          <span className="grid gap-3">
            <span>Students see it as cancelled. You can&apos;t undo this, but you can schedule it again.</span>
            {data.inSeries && (
              <RadioGroup
                aria-label="Which classes"
                value={scope}
                onValueChange={(v) => setScope(v === 'following' ? 'following' : 'one')}
                options={[
                  { value: 'one', label: 'Only this class' },
                  { value: 'following', label: 'This and the following classes in the series' },
                ]}
              />
            )}
            <Checkbox
              label="Tell the invited students"
              checked={notifyOnCancel}
              onCheckedChange={(v) => setNotifyOnCancel(v === true)}
            />
          </span>
        }
        confirmLabel="Cancel class"
        cancelLabel="Keep class"
        onConfirm={async () => {
          const r = await cancelClassAction({ classId: data.id, scope, notifyStudents: notifyOnCancel });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(r.data.cancelled > 1 ? `${r.data.cancelled} classes cancelled` : 'Class cancelled');
          router.refresh();
        }}
      />
    </div>
  );
}

function RescheduleDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: ClassActionsData;
}) {
  const [date, setDate] = useState(data.date);
  const [time, setTime] = useState(data.time);
  const [duration, setDuration] = useState(String(data.durationMin));
  const [notify, setNotify] = useState(true);
  const [allow, setAllow] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [clash, setClash] = useState(false);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const durations = DURATION_OPTIONS.map(String).includes(duration)
    ? DURATION_OPTIONS.map(String)
    : [duration, ...DURATION_OPTIONS.map(String)];

  async function save() {
    setPending(true);
    const r = await rescheduleClassAction({
      classId: data.id,
      date,
      time,
      durationMin: Number(duration),
      notifyStudents: notify,
      allowClashes: allow,
    }).catch(() => null);
    setPending(false);
    if (!r) return setFormError("Couldn't reach Debrief. Try again.");
    if (!r.ok) {
      setErrors(errorsOf(r.error.fieldErrors));
      setClash(r.error.code === 'CONFLICT');
      return setFormError(r.error.code === 'VALIDATION' ? 'Check the highlighted fields.' : r.error.message);
    }
    toast.success(notify ? 'Class moved. Students were told.' : 'Class moved');
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Reschedule class</DialogTitle>
          <DialogDescription>
            Times are in {data.timeZone}. Invites go back to “awaiting reply”.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {formError && <Alert tone={clash ? 'warning' : 'danger'}>{formError}</Alert>}
          <Field label="Date" required error={errors.date}>
            <DatePicker
              locale="en-IN"
              value={dateFromKey(date)}
              onValueChange={(d) => d && setDate(keyFromDate(d))}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start time" required error={errors.time}>
              <TimePicker value={time} onValueChange={setTime} />
            </Field>
            <Field label="Duration" error={errors.durationMin}>
              <Select
                value={duration}
                onValueChange={setDuration}
                options={durations.map((n) => ({ value: n, label: `${n} min` }))}
              />
            </Field>
          </div>
          <Checkbox
            label="Tell the invited students"
            checked={notify}
            onCheckedChange={(v) => setNotify(v === true)}
          />
          {clash && (
            <Checkbox label="Move it anyway" checked={allow} onCheckedChange={(v) => setAllow(v === true)} />
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Keep current time</Button>
          <Button variant="primary" loading={pending} onClick={() => void save()}>
            Move class
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  open,
  onOpenChange,
  data,
  subjects,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: ClassActionsData;
  subjects: PickerSubject[] | null;
}) {
  const aiOn = aiHelpersOn(useFeatures());
  const [title, setTitle] = useState(data.title);
  const [description, setDescription] = useState(data.description ?? '');
  const [link, setLink] = useState(data.meetingUrl ?? '');
  const [context, setContext] = useState(data.aiContext ?? '');
  const [sc, setSc] = useState({ subjectId: data.subjectId, chapterId: data.chapterId });
  const [topicIds, setTopicIds] = useState(data.topicIds);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const chapter = subjects?.find((s) => s.id === sc.subjectId)?.chapters.find((c) => c.id === sc.chapterId);

  async function save() {
    setPending(true);
    const r = await updateClassAction({
      classId: data.id,
      title,
      description,
      meetingUrl: link.trim(),
      aiContext: context,
      subjectId: sc.subjectId,
      chapterId: sc.chapterId,
      topicIds,
    }).catch(() => null);
    setPending(false);
    if (!r) return toast.error("Couldn't reach Debrief. Try again.");
    if (!r.ok) {
      setErrors(errorsOf(r.error.fieldErrors));
      if (r.error.code !== 'VALIDATION') toast.error(r.error.message);
      return;
    }
    toast.success('Class details saved');
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Edit class details</DialogTitle>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <Field label="Title" required error={errors.title}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
          </Field>
          <Field label="Description" optional error={errors.description}>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              minRows={2}
              maxLength={4000}
            />
          </Field>
          {subjects && (
            <>
              <SubjectChapterPicker
                subjects={subjects}
                value={sc}
                onValueChange={(v) => {
                  setSc(v);
                  setTopicIds([]);
                }}
                errors={{ subjectId: errors.subjectId, chapterId: errors.chapterId }}
              />
              {chapter && (
                <TopicPicker topics={chapter.topics} value={topicIds} onValueChange={setTopicIds} />
              )}
            </>
          )}
          <Field label="Meeting link" optional error={errors.meetingUrl}>
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              inputMode="url"
              className="font-mono"
            />
          </Field>
          <Field
            label="Class context"
            optional
            info={aiOn ? 'Notes the AI reads before it writes anything for this class.' : 'Your notes about this class.'}
          >
            <Textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
              minRows={2}
              maxLength={4000}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={pending} onClick={() => void save()}>
            Save details
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
