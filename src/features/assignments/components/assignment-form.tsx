'use client';

import { Check, Plus, Send, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  Chip,
  Cluster,
  Combobox,
  DateTimePicker,
  Field,
  Fieldset,
  Form,
  FormActions,
  FormError,
  FormField,
  IconButton,
  Input,
  InfoTip,
  Link,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Textarea,
  applyServerErrors,
  useZodForm,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SUBMISSION_FILE_KINDS, type SubmissionFileKind } from '@/db/schema/assessments';
import { DraftAssignmentButton } from '@/features/ai_content/client';
import { DifficultyField } from '@/features/difficulty/ui';
import { SubjectChapterPicker, TopicPicker, type PickerSubject } from '@/features/syllabus/client';
import { saveAssignmentAction } from '../actions';
import { FILE_KIND_LABELS } from '../policy';
import { assignmentInput, type AssignmentFieldsInput } from '../schemas';
import { fromWallClock, toWallClock } from '../zoned-time';
import { AttachmentsField, type UploadedAttachment } from './attachments-field';

export interface AssignmentFormOptions {
  batches: { id: string; name: string; size: number }[];
  students: { id: string; name: string; batchIds: string[]; batchNames: string[] }[];
  classes: { id: string; label: string }[];
  /** `difficulty` is on for the teacher. */
  difficulty: boolean;
  /** `ai_content` is on: show "Draft with AI". */
  aiDraft: boolean;
  /** Syllabus picker data; null when `syllabus` is off. */
  syllabus: { subjects: PickerSubject[]; batchSubjects: Record<string, string[]> } | null;
  /** Library items that can be attached as study material; null when `content_library` is off. */
  material: { id: string; title: string; typeLabel: string; draft: boolean }[] | null;
  /** The teacher's time zone: deadline pickers show and read times in it. */
  timeZone: string;
  timeZoneNote: string;
}

export interface AssignmentFormInitial {
  id?: string;
  status?: 'draft' | 'published' | 'closed';
  /** ISO strings for dates. */
  values: Omit<AssignmentFieldsInput, 'dueAt' | 'lateUntil'> & { dueAt: string | null; lateUntil: string | null };
  attachments: UploadedAttachment[];
}

const REMINDERS = [
  { value: '0', label: 'No reminder' },
  { value: '2', label: '2 hours before the deadline' },
  { value: '24', label: '1 day before the deadline' },
  { value: '48', label: '2 days before the deadline' },
];

function toDate(v: unknown): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === 'string' && v) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function AssignmentForm({ options, initial }: { options: AssignmentFormOptions; initial: AssignmentFormInitial }) {
  const router = useRouter();
  const editing = Boolean(initial.id);
  const isDraft = !initial.id || initial.status === 'draft';
  const [intent, setIntent] = useState<'share' | 'save'>('share');
  const [uploading, setUploading] = useState(false);

  const form = useZodForm(assignmentInput, {
    defaultValues: {
      ...initial.values,
      dueAt: toDate(initial.values.dueAt),
      lateUntil: toDate(initial.values.lateUntil),
    },
  });
  const v = useWatch({ control: form.control });

  const allBatchIds = options.batches.map((b) => b.id);
  const batchIds = v.batchIds ?? [];
  const studentIds = v.studentIds ?? [];
  const everyone =
    allBatchIds.length > 0 && allBatchIds.every((id) => batchIds.includes(id)) && studentIds.length === 0;
  const [mode, setMode] = useState<'everyone' | 'choose'>(everyone ? 'everyone' : 'choose');

  const selectedStudents = new Set(studentIds);
  for (const s of options.students) if (s.batchIds.some((b) => batchIds.includes(b))) selectedStudents.add(s.id);

  function chooseMode(next: 'everyone' | 'choose') {
    setMode(next);
    if (next === 'everyone') {
      form.setValue('batchIds', allBatchIds, { shouldDirty: true });
      form.setValue('studentIds', [], { shouldDirty: true });
    }
  }

  function toggleBatch(id: string) {
    const next = batchIds.includes(id) ? batchIds.filter((b) => b !== id) : [...batchIds, id];
    form.setValue('batchIds', next, { shouldDirty: true, shouldValidate: true });
  }

  function toggleStudent(id: string) {
    const next = studentIds.includes(id) ? studentIds.filter((s) => s !== id) : [...studentIds, id];
    form.setValue('studentIds', next, { shouldDirty: true, shouldValidate: true });
  }

  const fileKinds = (v.fileKinds ?? []) as SubmissionFileKind[];
  function toggleKind(k: SubmissionFileKind) {
    form.setValue('fileKinds', fileKinds.includes(k) ? fileKinds.filter((x) => x !== k) : [...fileKinds, k], {
      shouldDirty: true,
    });
  }

  const tz = options.timeZone;
  const zonedValue = (val: unknown): Date | null => {
    const d = toDate(val);
    return d ? toWallClock(d, tz) : null;
  };
  const fromPicker = (wall: Date | null): Date | null => (wall ? fromWallClock(wall, tz) : null);

  const subjectId = str(v.subjectId);
  const chapterId = str(v.chapterId);
  const topicIds = strings(v.topicIds);
  const chapterTopics =
    options.syllabus?.subjects.find((x) => x.id === subjectId)?.chapters.find((c) => c.id === chapterId)?.topics ?? [];
  const preferredSubjectIds = [
    ...new Set(batchIds.flatMap((b) => (b ? (options.syllabus?.batchSubjects[b] ?? []) : []))),
  ];

  const rubric = v.rubric ?? null;
  function setRubric(next: { id: string; label: string; points: number }[] | null) {
    form.setValue('rubric', next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  }

  return (
    <Form
      form={form}
      onSubmit={async (values) => {
        if (uploading) {
          toast.warning('Wait for the files to finish uploading');
          return;
        }
        const share = isDraft && intent === 'share';
        const res = await saveAssignmentAction({ id: initial.id, share, fields: values });
        if (!res.ok) {
          const mapped: Record<string, string[]> = {};
          for (const [key, msgs] of Object.entries(res.error.fieldErrors ?? {})) {
            mapped[key.replace(/^fields\./, '')] = msgs;
          }
          applyServerErrors(form, mapped, Object.keys(mapped).length ? undefined : res.error.message);
          toast.error(res.error.message || 'Couldn’t save the assignment');
          return;
        }
        if (res.data.shared && share) toast.success(`Assignment sent to ${selectedStudents.size} students`);
        else if (editing) toast.success('Assignment updated');
        else toast.success('Draft saved. Share it when you’re ready.');
        router.push(`/teach/assignments/${res.data.id}`);
        router.refresh();
      }}
      onInvalid={() => toast.error('Check the highlighted fields')}
    >
      <FormError />
      <Card>
        <CardHeader title="What students do" titleAs="h2" />
        <Stack gap="lg">
          <FormField control={form.control} name="title" label="Title" required>
            {(f) => (
              <Input
                {...f}
                value={typeof f.value === 'string' ? f.value : ''}
                placeholder="e.g. Implement Dijkstra with a heap"
                maxLength={160}
              />
            )}
          </FormField>
          {options.classes.length > 0 && (
            <FormField
              control={form.control}
              name="classId"
              label="Class"
              optional
              hint={
                v.classId
                  ? 'Students see which class this follows up on.'
                  : 'Link it to a class so it shows on the class page.'
              }
            >
              {(f) => (
                <Select
                  value={f.value ?? 'none'}
                  onValueChange={(val) => f.onChange(val === 'none' ? null : val)}
                  options={[{ value: 'none', label: 'No class' }, ...options.classes.map((c) => ({ value: c.id, label: c.label }))]}
                />
              )}
            </FormField>
          )}
          {options.aiDraft && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-small text-ink-3">
                {v.classId
                  ? 'The AI drafts from what was covered in this class.'
                  : 'Pick a class or topics, and the AI drafts the tasks for you to review.'}
              </span>
              <DraftAssignmentButton
                classId={str(v.classId)}
                topicIds={topicIds}
                difficulty={v.difficulty ?? null}
                marks={num(v.marks)}
                onDraft={(d) => {
                  if (!str(v.title)) form.setValue('title', d.title, { shouldDirty: true, shouldValidate: true });
                  form.setValue('instructions', d.instructions, { shouldDirty: true });
                  form.setValue('marks', d.marks, { shouldDirty: true });
                  setRubric(
                    d.rubric.length
                      ? d.rubric.map((c, i) => ({ id: `ai${Date.now().toString(36)}${i}`, label: c.label, points: c.points }))
                      : null,
                  );
                }}
              />
            </div>
          )}
          <FormField control={form.control} name="instructions" label="Description and instructions" optional>
            {(f) => (
              <Textarea
                {...f}
                value={typeof f.value === 'string' ? f.value : ''}
                placeholder="What should students do? How will it be marked?"
                minRows={5}
                maxLength={20000}
              />
            )}
          </FormField>
          <FormField control={form.control} name="attachmentFileIds" label="Files for students" optional>
            {() => (
              <AttachmentsField
                initial={initial.attachments}
                onChange={(ids) => form.setValue('attachmentFileIds', ids, { shouldDirty: true })}
                onBusyChange={setUploading}
              />
            )}
          </FormField>
          {options.syllabus && (
            <Stack gap="md">
              {options.syllabus.subjects.length > 0 ? (
                <>
                  <SubjectChapterPicker
                    subjects={options.syllabus.subjects}
                    preferredSubjectIds={preferredSubjectIds}
                    value={{ subjectId, chapterId }}
                    onValueChange={(next) => {
                      form.setValue('subjectId', next.subjectId, { shouldDirty: true });
                      form.setValue('chapterId', next.chapterId, { shouldDirty: true });
                      if (next.chapterId !== chapterId) form.setValue('topicIds', [], { shouldDirty: true });
                    }}
                    errors={{
                      subjectId: form.formState.errors.subjectId?.message,
                      chapterId: form.formState.errors.chapterId?.message,
                    }}
                  />
                  <TopicPicker
                    topics={chapterTopics}
                    value={topicIds}
                    onValueChange={(ids) => form.setValue('topicIds', ids, { shouldDirty: true })}
                    label="Topics it practises"
                    hint="Pick the chapter's topics this assignment works on."
                    error={form.formState.errors.topicIds?.message}
                  />
                </>
              ) : (
                <p className="text-small text-ink-3">
                  Link assignments to chapters and topics once you add a subject on the{' '}
                  <Link href="/teach/syllabus">Syllabus page</Link>.
                </p>
              )}
            </Stack>
          )}
          {options.material && (
            <FormField
              control={form.control}
              name="contentItemIds"
              label="Study material"
              optional
              info="Students get these items from your library when you send the assignment. Drafts are published when they’re shared."
              hint={
                options.material.length
                  ? 'Notes, flashcards or practice from your library that help with this assignment.'
                  : undefined
              }
            >
              {(f) =>
                options.material?.length ? (
                  <Combobox
                    multiple
                    value={strings(f.value)}
                    onValueChange={(ids) => f.onChange(ids)}
                    placeholder="Choose from your library…"
                    searchPlaceholder="Search your library…"
                    emptyMessage="Nothing in your library matches"
                    options={options.material.map((m) => ({
                      value: m.id,
                      label: m.title,
                      group: m.typeLabel,
                      description: m.draft ? 'Draft · shared when you send the assignment' : undefined,
                    }))}
                  />
                ) : (
                  <p className="text-small text-ink-3">
                    Your library is empty. <Link href="/teach/library">Add notes or practice</Link> to attach them here.
                  </p>
                )
              }
            </FormField>
          )}
          <DifficultyField
            enabled={options.difficulty}
            value={v.difficulty ?? null}
            onValueChange={(level) => form.setValue('difficulty', level, { shouldDirty: true })}
            hint="Students see this on the assignment."
            error={form.formState.errors.difficulty?.message}
          />
        </Stack>
      </Card>

      <Card>
        <Stack gap="md">
          <Cluster justify="between">
            <span className="flex items-center gap-1.5 text-h3 font-display">
              Who gets this assignment
              <InfoTip label="About batches">
                A batch is a set of students: a whole class, or a smaller group such as Needs support. Pick one to
                select everyone in it, then add or remove students below.
              </InfoTip>
            </span>
            <span className="text-small text-ink-3">
              {selectedStudents.size} of {options.students.length} selected
            </span>
          </Cluster>
          <SegmentedControl
            aria-label="Who gets this assignment"
            value={mode}
            onValueChange={chooseMode}
            options={[
              { value: 'everyone', label: `Everyone (${options.students.length})` },
              { value: 'choose', label: 'Choose batches or students' },
            ]}
          />
          {mode === 'choose' && (
            <Stack gap="md">
              <Fieldset legend="Batches">
                {options.batches.length ? (
                  <Cluster gap="sm">
                    {options.batches.map((b) => (
                      <Chip
                        key={b.id}
                        selected={batchIds.includes(b.id)}
                        icon={batchIds.includes(b.id) ? <Check aria-hidden /> : undefined}
                        onClick={() => toggleBatch(b.id)}
                      >
                        {b.name} · {b.size}
                      </Chip>
                    ))}
                  </Cluster>
                ) : (
                  <p className="text-small text-ink-3">
                    No batches yet. Add students to batches on the Students page.
                  </p>
                )}
              </Fieldset>
              <Fieldset legend="Students">
                <Cluster gap="sm">
                  {options.students.map((s) => {
                    const viaBatch = s.batchIds.some((b) => batchIds.includes(b));
                    return (
                      <Chip
                        key={s.id}
                        selected={viaBatch || studentIds.includes(s.id)}
                        disabled={viaBatch}
                        title={viaBatch ? 'Included because their batch is picked' : undefined}
                        icon={viaBatch || studentIds.includes(s.id) ? <Check aria-hidden /> : undefined}
                        onClick={() => toggleStudent(s.id)}
                      >
                        {s.name}
                      </Chip>
                    );
                  })}
                </Cluster>
              </Fieldset>
            </Stack>
          )}
          {form.formState.errors.batchIds?.message && (
            <p role="alert" className="text-small text-danger">
              {form.formState.errors.batchIds.message}
            </p>
          )}
        </Stack>
      </Card>

      <Card>
        <CardHeader title="Deadline and marks" titleAs="h2" />
        <Stack gap="lg">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
            <FormField control={form.control} name="dueAt" label="Deadline" optional>
              {(f) => (
                <DateTimePicker
                  value={zonedValue(f.value)}
                  onValueChange={(wall) => f.onChange(fromPicker(wall))}
                  defaultTime="23:59"
                  dateLabel="Due date"
                  timeLabel="Due time"
                  timeZoneNote={options.timeZoneNote}
                />
              )}
            </FormField>
            <FormField control={form.control} name="marks" label="Marks" required>
              {(f) => (
                <NumberInput
                  value={num(f.value)}
                  onValueChange={(n) => f.onChange(n ?? 0)}
                  min={0}
                  max={1000}
                  unit="marks"
                />
              )}
            </FormField>
          </div>
          <FormField
            control={form.control}
            name="remindBeforeHours"
            label="Reminder"
            info="Students who haven’t handed in get a reminder in the app (and by email when notifications are on). You can also remind them any time from the assignment page."
          >
            {(f) => (
              <Select
                value={String(num(f.value) ?? 24)}
                onValueChange={(val) => f.onChange(Number(val))}
                options={REMINDERS}
              />
            )}
          </FormField>
          <Fieldset legend="Late work">
            <Stack gap="md">
              <FormField control={form.control} name="allowLate" label="Late work" hideLabel>
                {(f) => (
                  <Checkbox
                    checked={f.value === true}
                    onCheckedChange={(c) => f.onChange(c === true)}
                    label="Accept late work"
                    description="Work handed in after the deadline is marked late. You can take marks off for it."
                  />
                )}
              </FormField>
              {v.allowLate && (
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                  <FormField
                    control={form.control}
                    name="lateUntil"
                    label="Accept late work until"
                    optional
                    hint="Leave empty to accept late work any time."
                  >
                    {(f) => (
                      <DateTimePicker
                        value={zonedValue(f.value)}
                        onValueChange={(wall) => f.onChange(fromPicker(wall))}
                        defaultTime="23:59"
                        dateLabel="Late work date"
                        timeLabel="Late work time"
                        timeZoneNote={options.timeZoneNote}
                      />
                    )}
                  </FormField>
                  <FormField
                    control={form.control}
                    name="latePenaltyPct"
                    label="Late penalty"
                    info="Taken off the marks you give for late work, e.g. 10% of 18 marks leaves 16.2."
                  >
                    {(f) => (
                      <NumberInput
                        value={num(f.value)}
                        onValueChange={(n) => f.onChange(n ?? 0)}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                      />
                    )}
                  </FormField>
                </div>
              )}
            </Stack>
          </Fieldset>
        </Stack>
      </Card>

      <Card>
        <CardHeader title="Students can submit" titleAs="h2" />
        <Stack gap="md">
          <FormField control={form.control} name="allowText" label="A typed answer" hideLabel>
            {(f) => (
              <Checkbox
                checked={f.value !== false}
                onCheckedChange={(c) => f.onChange(c === true)}
                label="A typed answer"
              />
            )}
          </FormField>
          <FormField control={form.control} name="allowFiles" label="File uploads" hideLabel>
            {(f) => (
              <Checkbox
                checked={f.value !== false}
                onCheckedChange={(c) => f.onChange(c === true)}
                label="File uploads"
              />
            )}
          </FormField>
          {v.allowFiles !== false && (
            <Stack gap="md" className="border-l-2 border-line pl-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField control={form.control} name="maxFiles" label="Files per student">
                  {(f) => (
                    <NumberInput value={num(f.value)} onValueChange={(n) => f.onChange(n ?? 1)} min={1} max={20} />
                  )}
                </FormField>
                <FormField control={form.control} name="maxFileMb" label="Size limit per file">
                  {(f) => (
                    <NumberInput
                      value={num(f.value)}
                      onValueChange={(n) => f.onChange(n ?? 1)}
                      min={1}
                      max={100}
                      unit="MB"
                    />
                  )}
                </FormField>
              </div>
              <Field
                label="Allowed file types"
                hint={fileKinds.length ? undefined : 'Nothing picked: any document or image is accepted.'}
              >
                <Cluster gap="sm" role="group" aria-label="Allowed file types">
                  {SUBMISSION_FILE_KINDS.map((k) => (
                    <Chip key={k} selected={fileKinds.includes(k)} onClick={() => toggleKind(k)}>
                      {FILE_KIND_LABELS[k]}
                    </Chip>
                  ))}
                </Cluster>
              </Field>
            </Stack>
          )}
        </Stack>
      </Card>

      <Card>
        <CardHeader
          title="Rubric"
          titleAs="h2"
          description="Optional. Mark each part separately; the parts add up to the total marks."
          actions={
            rubric === null ? (
              <Button
                size="sm"
                iconLeft={<Plus aria-hidden />}
                onClick={() =>
                  setRubric([
                    { id: 'c1', label: 'Correctness', points: Math.max(1, num(v.marks) ?? 10) },
                  ])
                }
              >
                Add a rubric
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setRubric(null)}>
                Remove rubric
              </Button>
            )
          }
        />
        {rubric !== null && (
          <Stack gap="sm">
            {rubric.map((c, i) => (
              <div key={c.id ?? i} className="grid grid-cols-[minmax(0,1fr)_120px_auto] items-end gap-2">
                <Field label={`Criterion ${i + 1}`} hideLabel={i > 0}>
                  <Input
                    value={c.label ?? ''}
                    placeholder="e.g. Explanation"
                    onChange={(e) =>
                      setRubric(
                        rubric.map((x, j) => ({
                          id: x.id ?? `c${j + 1}`,
                          label: j === i ? e.target.value : (x.label ?? ''),
                          points: x.points ?? 1,
                        })),
                      )
                    }
                  />
                </Field>
                <Field label="Marks" hideLabel={i > 0}>
                  <NumberInput
                    value={c.points ?? null}
                    min={1}
                    max={1000}
                    onValueChange={(n) =>
                      setRubric(
                        rubric.map((x, j) => ({
                          id: x.id ?? `c${j + 1}`,
                          label: x.label ?? '',
                          points: j === i ? (n ?? 1) : (x.points ?? 1),
                        })),
                      )
                    }
                  />
                </Field>
                <IconButton
                  label={`Remove criterion ${i + 1}`}
                  icon={<Trash2 />}
                  onClick={() =>
                    setRubric(
                      rubric
                        .filter((_, j) => j !== i)
                        .map((x, j) => ({ id: x.id ?? `c${j + 1}`, label: x.label ?? '', points: x.points ?? 1 })),
                    )
                  }
                />
              </div>
            ))}
            <Cluster justify="between">
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Plus aria-hidden />}
                onClick={() =>
                  setRubric([
                    ...rubric.map((x, j) => ({ id: x.id ?? `c${j + 1}`, label: x.label ?? '', points: x.points ?? 1 })),
                    { id: `c${Date.now().toString(36)}`, label: '', points: 1 },
                  ])
                }
              >
                Add criterion
              </Button>
              <span className="text-small text-ink-3">
                {rubric.reduce((s, c) => s + (c.points ?? 0), 0)} of {num(v.marks) ?? 0} marks
              </span>
            </Cluster>
            {form.formState.errors.rubric?.message && (
              <p role="alert" className="text-small text-danger">
                {form.formState.errors.rubric.message}
              </p>
            )}
          </Stack>
        )}
      </Card>

      <FormActions sticky>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
        {isDraft ? (
          <>
            <Button
              type="submit"
              variant="secondary"
              loading={form.formState.isSubmitting && intent === 'save'}
              onClick={() => setIntent('save')}
            >
              {editing ? 'Save draft' : 'Save as draft'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="max-sm:order-first max-sm:basis-full"
              iconLeft={<Send aria-hidden />}
              loading={form.formState.isSubmitting && intent === 'share'}
              onClick={() => setIntent('share')}
            >
              Create and send to students
            </Button>
          </>
        ) : (
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Save
          </Button>
        )}
      </FormActions>
    </Form>
  );
}
