'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, Check, Sparkles, Users } from 'lucide-react';
import {
  Alert,
  Button,
  Callout,
  Checkbox,
  Chip,
  Combobox,
  DatePicker,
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
  Textarea,
  TimePicker,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SubjectChapterPicker, TopicPicker, type PickerSubject } from '@/features/syllabus/client';
import type { PublicError } from '@/lib/errors';
import { aiHelpersOn } from '@/lib/features/catalog';
import { useFeatures } from '@/lib/features/client';
import { detectMeetingPlatform, isSupportedMeetingUrl } from '@/lib/recall/meeting-url';
import { checkClashesAction, scheduleClassAction } from '../actions';
import { DURATION_OPTIONS } from '../schemas';
import { PLATFORM_LABEL } from './class-bits';
import { dateFromKey, keyFromDate, WEEKDAYS } from './date-keys';

export interface ScheduleFormData {
  batches: { id: string; name: string; color: string; mine: boolean; studentIds: string[] }[];
  students: { id: string; name: string; email: string }[];
  /** Null when `syllabus` is off. */
  syllabus: { subjects: PickerSubject[]; batchSubjects: Record<string, string[]> } | null;
  timeZone: string;
  /** Whether the recording bot is on (changes the meeting link hint). */
  botOn: boolean;
}

export interface SchedulePrefill {
  date?: string;
  time?: string;
  batchId?: string;
}

type Errors = Record<string, string | undefined>;

function firstErrors(error: PublicError | null): Errors {
  const out: Errors = {};
  for (const [k, v] of Object.entries(error?.fieldErrors ?? {})) out[k] = Array.isArray(v) ? v[0] : String(v);
  return out;
}

function defaultDate() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return keyFromDate(d);
}

/** "Schedule a class" — batches → subject → chapter (→ topics), when, link, who, repeat, invites, context. */
export function ScheduleClassDialog({
  data,
  open,
  onOpenChange,
  prefill,
}: {
  data: ScheduleFormData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefill?: SchedulePrefill;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        {/* Mounted only while open, so every opening starts from a fresh form with the prefill. */}
        {open && <ScheduleClassForm data={data} prefill={prefill} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function initialBatches(data: ScheduleFormData, prefill?: SchedulePrefill) {
  return prefill?.batchId && data.batches.some((x) => x.id === prefill.batchId) ? [prefill.batchId] : [];
}

function ScheduleClassForm({
  data,
  prefill,
  onClose,
}: {
  data: ScheduleFormData;
  prefill?: SchedulePrefill;
  onClose: () => void;
}) {
  const aiOn = aiHelpersOn(useFeatures());
  const onOpenChange = (o: boolean) => {
    if (!o) onClose();
  };
  const router = useRouter();
  const [batchIds, setBatchIds] = useState<string[]>(() => initialBatches(data, prefill));
  const [subject, setSubject] = useState<{ subjectId: string | null; chapterId: string | null }>(() => ({
    subjectId:
      initialBatches(data, prefill).flatMap((id) => data.syllabus?.batchSubjects[id] ?? [])[0] ?? null,
    chapterId: null,
  }));
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(prefill?.date ?? defaultDate());
  const [time, setTime] = useState(prefill?.time ?? '17:00');
  const [duration, setDuration] = useState('60');
  const [link, setLink] = useState('');
  const [selected, setSelected] = useState<string[]>(() => [
    ...new Set(
      initialBatches(data, prefill).flatMap((id) => data.batches.find((x) => x.id === id)?.studentIds ?? []),
    ),
  ]);
  const [repeat, setRepeat] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [until, setUntil] = useState('');
  const [sendInvites, setSendInvites] = useState(true);
  const [context, setContext] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [clashNote, setClashNote] = useState<{ block: string[]; warn: string[] } | null>(null);
  const [allowClashes, setAllowClashes] = useState(false);
  const [pending, setPending] = useState(false);

  const batchStudents = useMemo(
    () => new Set(batchIds.flatMap((id) => data.batches.find((b) => b.id === id)?.studentIds ?? [])),
    [batchIds, data.batches],
  );

  function toggleBatch(id: string) {
    const next = batchIds.includes(id) ? batchIds.filter((x) => x !== id) : [...batchIds, id];
    setBatchIds(next);
    setSelected([
      ...new Set(next.flatMap((bid) => data.batches.find((b) => b.id === bid)?.studentIds ?? [])),
    ]);
    if (!subject.subjectId && data.syllabus) {
      const linked = next.flatMap((bid) => data.syllabus?.batchSubjects[bid] ?? [])[0];
      if (linked) setSubject({ subjectId: linked, chapterId: null });
    }
  }

  // Live clash check (debounced).
  const canCheck = Boolean(date && time && (batchIds.length > 0 || selected.length > 0));
  useEffect(() => {
    if (!canCheck) return;
    const handle = setTimeout(async () => {
      const r = await checkClashesAction({
        date,
        time,
        durationMin: Number(duration),
        batchIds,
        studentIds: selected,
        repeat: repeat && Boolean(until),
        recurrence: repeat && until ? { weekdays, until } : undefined,
      });
      if (!r.ok) return setClashNote(null);
      const block = [
        ...new Set(
          r.data.flatMap((c) => c.clashes.filter((x) => x.severity === 'block').map((x) => x.message)),
        ),
      ];
      const warn = [
        ...new Set(
          r.data.flatMap((c) => c.clashes.filter((x) => x.severity === 'warn').map((x) => x.message)),
        ),
      ];
      setClashNote(block.length || warn.length ? { block, warn } : null);
    }, 400);
    return () => clearTimeout(handle);
  }, [canCheck, date, time, duration, batchIds, selected, repeat, weekdays, until]);
  const clashShown = canCheck ? clashNote : null;

  const platform = link.trim() ? detectMeetingPlatform(link.trim()) : null;
  const chapter = data.syllabus?.subjects
    .find((s) => s.id === subject.subjectId)
    ?.chapters.find((c) => c.id === subject.chapterId);

  async function submit() {
    const local: Errors = {};
    if (!title.trim()) local.title = 'Give the class a title.';
    if (batchIds.length === 0 && selected.length === 0)
      local.batchIds = 'Pick a batch or at least one student to invite.';
    if (repeat && !until) local['recurrence.until'] = 'Pick the last date of the series.';
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    setPending(true);
    setFormError(null);
    const excluded = [...batchStudents].filter((id) => !selected.includes(id));
    const extra = selected.filter((id) => !batchStudents.has(id));
    const r = await scheduleClassAction({
      title,
      batchIds,
      studentIds: extra,
      excludedStudentIds: excluded,
      subjectId: subject.subjectId,
      chapterId: subject.chapterId,
      topicIds,
      date,
      time,
      durationMin: Number(duration),
      meetingUrl: link.trim(),
      repeat,
      recurrence: repeat ? { weekdays, until } : undefined,
      sendInvites,
      aiContext: context,
      allowClashes,
    }).catch(() => null);
    setPending(false);
    if (!r) {
      setFormError("Couldn't reach Debrief. Check your connection and try again.");
      return;
    }
    if (!r.ok) {
      setErrors(firstErrors(r.error));
      setFormError(r.error.code === 'VALIDATION' ? 'Check the highlighted fields.' : r.error.message);
      return;
    }
    const n = r.data.classIds.length;
    toast.success(
      sendInvites && r.data.invited
        ? `${n > 1 ? `${n} classes` : 'Class'} scheduled. Invites sent to ${r.data.invited} student${r.data.invited === 1 ? '' : 's'}.`
        : `${n > 1 ? `${n} classes` : 'Class'} scheduled and added to your calendar`,
    );
    onOpenChange(false);
    router.push(`/teach/classes/${r.data.classIds[0]}`);
  }

  const studentOptions = data.students.map((s) => ({
    value: s.id,
    label: s.name,
    description: s.email,
    group: batchStudents.has(s.id) ? 'In the chosen batches' : 'Other students',
  }));

  return (
    <>
      <DialogHeader>
        <DialogTitle>Schedule a class</DialogTitle>
        <DialogDescription>Times are in {data.timeZone}.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <form
          id="schedule-class-form"
          noValidate
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {formError && <Alert tone="danger">{formError}</Alert>}
          <Field label="For which batch?" error={errors.batchIds}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Batches">
              {data.batches.length === 0 && (
                <span className="text-small text-ink-3">No batches yet. Invite students below.</span>
              )}
              {data.batches.map((b) => (
                <Chip
                  key={b.id}
                  selected={batchIds.includes(b.id)}
                  icon={batchIds.includes(b.id) ? <Check aria-hidden /> : <Users aria-hidden />}
                  onClick={() => toggleBatch(b.id)}
                >
                  {b.name}
                </Chip>
              ))}
            </div>
          </Field>
          {data.syllabus && (
            <div className="grid gap-3">
              <SubjectChapterPicker
                subjects={data.syllabus.subjects}
                value={subject}
                preferredSubjectIds={batchIds.flatMap((b) => data.syllabus?.batchSubjects[b] ?? [])}
                onValueChange={(v) => {
                  setSubject(v);
                  setTopicIds([]);
                }}
                errors={{ subjectId: errors.subjectId, chapterId: errors.chapterId }}
              />
              {chapter && (
                <TopicPicker
                  topics={chapter.topics}
                  value={topicIds}
                  onValueChange={setTopicIds}
                  error={errors.topicIds}
                />
              )}
            </div>
          )}
          <Field label="Class title" required error={errors.title}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Graphs III: Minimum Spanning Trees"
              maxLength={160}
            />
          </Field>
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <Field label="Date" required error={errors.date}>
              <DatePicker
                locale="en-IN"
                value={dateFromKey(date)}
                onValueChange={(d) => d && setDate(keyFromDate(d))}
              />
            </Field>
            <Field label="Start time" required error={errors.time}>
              <TimePicker value={time} onValueChange={setTime} />
            </Field>
            <Field label="Duration" error={errors.durationMin}>
              <Select
                value={duration}
                onValueChange={setDuration}
                options={DURATION_OPTIONS.map((n) => ({ value: String(n), label: `${n} min` }))}
              />
            </Field>
          </div>
          <Field
            label="Meeting link"
            optional
            info={
              data.botOn
                ? 'Students join with this link. The class recorder joins the same link at the start time to record the class.'
                : 'Students join with this link from the class page and their invite.'
            }
            hint={
              platform
                ? platform === 'other'
                  ? `Students can join with this link.${data.botOn ? ' The recorder supports Google Meet, Zoom, Microsoft Teams and Webex.' : ''}`
                  : `Detected ${PLATFORM_LABEL[platform]}${isSupportedMeetingUrl(link) ? '' : ' (check the link is complete)'}`
                : 'Paste a Google Meet, Zoom, Microsoft Teams or Webex link. You can add it later.'
            }
            error={errors.meetingUrl}
          >
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://meet.google.com/abc-defg-hij"
              inputMode="url"
              className="font-mono"
            />
          </Field>
          <Field
            label="Invite students"
            hint={
              batchIds.length
                ? `Everyone in ${batchIds.map((id) => data.batches.find((b) => b.id === id)?.name).join(', ')} is selected. Add or remove anyone.`
                : 'Pick a batch above to select its students, or choose students here.'
            }
            error={errors.studentIds}
          >
            <Combobox
              multiple
              options={studentOptions}
              value={selected}
              onValueChange={setSelected}
              placeholder="Choose students…"
              searchPlaceholder="Search students"
              maxVisibleChips={6}
            />
          </Field>
          <div className="grid gap-3 rounded-md border border-line p-3">
            <Checkbox
              label="Repeat every week"
              description="Creates one class per week until the end date. Each class can be moved or cancelled on its own."
              checked={repeat}
              onCheckedChange={(v) => setRepeat(v === true)}
            />
            {repeat && (
              <div className="grid gap-3 pl-7 max-sm:pl-0">
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-small font-semibold text-ink">On</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map(([n, label]) => (
                      <Chip
                        key={n}
                        selected={weekdays.includes(n)}
                        onClick={() =>
                          setWeekdays(
                            weekdays.includes(n) ? weekdays.filter((x) => x !== n) : [...weekdays, n],
                          )
                        }
                      >
                        {label}
                      </Chip>
                    ))}
                  </div>
                  <p className="text-caption text-ink-3">None picked = the weekday of the first class.</p>
                  {errors['recurrence.weekdays'] && (
                    <p role="alert" className="text-caption text-danger">
                      {errors['recurrence.weekdays']}
                    </p>
                  )}
                </fieldset>
                <Field label="Until" required error={errors['recurrence.until']}>
                  <DatePicker
                    locale="en-IN"
                    value={until ? dateFromKey(until) : null}
                    onValueChange={(d) => setUntil(d ? keyFromDate(d) : '')}
                    min={dateFromKey(date)}
                  />
                </Field>
              </div>
            )}
          </div>
          <Checkbox
            label="Send calendar invites"
            description="Each student gets an email invite with the link, and an in-app notice if they have an account."
            checked={sendInvites}
            onCheckedChange={(v) => setSendInvites(v === true)}
          />
          <Field
            label="Class context"
            optional
            info={
              aiOn
                ? 'Notes for the AI, like the week of the course or what to focus on. It uses them when writing the summary and practice material.'
                : 'Your notes about this class, like the week of the course or what to focus on.'
            }
          >
            <Textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="What this class is about, anything to focus on"
              maxLength={4000}
              minRows={2}
            />
          </Field>
          {clashShown && (
            <ClashAlert note={clashShown}>
              {clashShown.block.length > 0 && (
                <Checkbox
                  label="Schedule anyway"
                  checked={allowClashes}
                  onCheckedChange={(v) => setAllowClashes(v === true)}
                />
              )}
            </ClashAlert>
          )}
          {aiOn && (
            <Callout tone="ai" icon={<Sparkles aria-hidden />}>
              After the class you&apos;ll review it and choose what to share, then Debrief writes the summary,
              action items and practice material.
            </Callout>
          )}
        </form>
      </DialogBody>
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button
          variant="primary"
          type="submit"
          form="schedule-class-form"
          loading={pending}
          iconLeft={<CalendarPlus aria-hidden />}
        >
          {repeat ? 'Schedule classes' : 'Schedule class'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function ClashAlert({
  note,
  children,
}: {
  note: { block: string[]; warn: string[] };
  children?: ReactNode;
}) {
  return (
    <Alert
      tone={note.block.length ? 'danger' : 'warning'}
      title={note.block.length ? 'This time clashes' : 'Heads up'}
    >
      <ul className="grid gap-1">
        {[...note.block, ...note.warn].slice(0, 4).map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      {children && <div className="mt-2">{children}</div>}
    </Alert>
  );
}

export function ScheduleButton({
  data,
  prefill,
  label = 'Schedule a class',
  variant = 'primary',
}: {
  data: ScheduleFormData;
  prefill?: SchedulePrefill;
  label?: string;
  variant?: 'primary' | 'secondary';
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} iconLeft={<CalendarPlus aria-hidden />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ScheduleClassDialog data={data} open={open} onOpenChange={setOpen} prefill={prefill} />
    </>
  );
}
