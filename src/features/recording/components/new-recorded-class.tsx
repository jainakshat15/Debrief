'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import NextLink from 'next/link';
import { Bot, Check, Upload, Users, Video } from 'lucide-react';
import {
  Alert,
  Button,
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
  FileDropzone,
  Input,
  formatBytes,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SubjectChapterPicker, type PickerSubject } from '@/features/syllabus/client';
import type { PublicError } from '@/lib/errors';
import { detectMeetingPlatform, isSupportedMeetingUrl } from '@/lib/recall/meeting-url';
import { recordAdHocAction, uploadNewClassAction } from '../actions';
import { uploadRecordingFile } from './upload-recording';

export interface NewRecordedClassData {
  orgId: string;
  timeZone: string;
  /** Today in the teacher's zone ("YYYY-MM-DD"), so server and browser agree. */
  today: string;
  maxBytes: number;
  batches: { id: string; name: string; studentIds: string[] }[];
  students: { id: string; name: string; email: string }[];
  /** Null when `syllabus` is off. */
  /** The server has a meeting bot ("Record by link"). */
  botOn: boolean;
  /** The server turns speech into text. */
  transcribes: boolean;
  syllabus: { subjects: PickerSubject[]; batchSubjects: Record<string, string[]> } | null;
}

type Mode = 'link' | 'upload';
type Errors = Record<string, string | undefined>;

const PLATFORM_NAME: Record<string, string> = {
  google_meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  webex: 'Webex',
};

function firstErrors(error: PublicError | null): Errors {
  const out: Errors = {};
  for (const [k, v] of Object.entries(error?.fieldErrors ?? {})) out[k] = Array.isArray(v) ? v[0] : String(v);
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

/** Classes page header: "Record by link" and "Upload a recording", each creating a class for the recording. */
export function NewRecordedClassButtons({ data }: { data: NewRecordedClassData }) {
  const [open, setOpen] = useState<Mode | null>(null);
  return (
    <>
      <Button asChild iconLeft={<Video aria-hidden />}>
        <NextLink href="/teach/recorder">Class recorder</NextLink>
      </Button>
      {data.botOn && (
        <Button iconLeft={<Bot aria-hidden />} onClick={() => setOpen('link')}>
          Record by link
        </Button>
      )}
      <Button iconLeft={<Upload aria-hidden />} onClick={() => setOpen('upload')}>
        Upload a recording
      </Button>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent size="lg">
          {open && <NewRecordedClassForm key={open} mode={open} data={data} onClose={() => setOpen(null)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewRecordedClassForm({ mode, data, onClose }: { mode: Mode; data: NewRecordedClassData; onClose: () => void }) {
  const router = useRouter();
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [subject, setSubject] = useState<{ subjectId: string | null; chapterId: string | null }>({
    subjectId: null,
    chapterId: null,
  });
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(data.today);
  const [selected, setSelected] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const batchStudents = useMemo(
    () => new Set(batchIds.flatMap((id) => data.batches.find((b) => b.id === id)?.studentIds ?? [])),
    [batchIds, data.batches],
  );

  function toggleBatch(id: string) {
    const next = batchIds.includes(id) ? batchIds.filter((x) => x !== id) : [...batchIds, id];
    setBatchIds(next);
    setSelected([...new Set(next.flatMap((bid) => data.batches.find((b) => b.id === bid)?.studentIds ?? []))]);
    if (!subject.subjectId && data.syllabus) {
      const linked = next.flatMap((bid) => data.syllabus?.batchSubjects[bid] ?? [])[0];
      if (linked) setSubject({ subjectId: linked, chapterId: null });
    }
  }

  const trimmed = link.trim();
  const platform = trimmed ? detectMeetingPlatform(trimmed) : null;
  const linkHint =
    platform && platform !== 'other'
      ? `Detected ${PLATFORM_NAME[platform] ?? 'the meeting'}${isSupportedMeetingUrl(trimmed) ? '' : ' (check the link is complete)'}`
      : 'Google Meet, Zoom, Microsoft Teams and Webex are supported.';

  const updateFile = (id: string, patch: Partial<DropzoneFile>) =>
    setFiles((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  async function submit() {
    const local: Errors = {};
    if (mode === 'link' && !isSupportedMeetingUrl(trimmed))
      local.meetingUrl = 'Paste a Google Meet, Zoom, Microsoft Teams or Webex meeting link.';
    if (mode === 'upload' && !files[0]?.file) local.file = 'Choose a video or audio file.';
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const common = {
      title,
      batchIds,
      studentIds: selected.filter((id) => !batchStudents.has(id)),
      excludedStudentIds: [...batchStudents].filter((id) => !selected.includes(id)),
      subjectId: subject.subjectId,
      chapterId: subject.chapterId,
    };
    try {
      if (mode === 'link') {
        const r = await recordAdHocAction({ ...common, meetingUrl: trimmed });
        if (!r.ok) {
          setErrors(firstErrors(r.error));
          setFormError(r.error.code === 'VALIDATION' ? 'Check the highlighted fields.' : r.error.message);
          return;
        }
        toast.success('The recorder is joining the meeting', {
          description: 'Let it in if your meeting has a waiting room.',
        });
        onClose();
        router.push(`/teach/classes/${r.data.classId}?tab=recording`);
        return;
      }
      const item = files[0];
      if (!item?.file) return;
      updateFile(item.id, { status: 'uploading', progress: 0, error: undefined });
      let fileId: string;
      try {
        fileId = await uploadRecordingFile(data.orgId, item.file, (progress) => updateFile(item.id, { progress }));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Upload failed.';
        updateFile(item.id, { status: 'error', error: message });
        setFormError(message);
        return;
      }
      updateFile(item.id, { status: 'done', progress: 100 });
      const r = await uploadNewClassAction({ ...common, fileId, date });
      if (!r.ok) {
        setErrors(firstErrors(r.error));
        setFormError(r.error.code === 'VALIDATION' ? 'Check the highlighted fields.' : r.error.message);
        return;
      }
      toast.success(data.transcribes ? 'Recording uploaded. We are transcribing it now.' : 'Recording uploaded.');
      onClose();
      router.push(`/teach/classes/${r.data.classId}?tab=recording`);
    } catch {
      setFormError("Couldn't reach Debrief. Check your connection and try again.");
    } finally {
      setPending(false);
    }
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
        <DialogTitle>{mode === 'link' ? 'Record a class by link' : 'Upload a class recording'}</DialogTitle>
        <DialogDescription>
          {mode === 'link'
            ? 'For a class that is running now. The recorder joins the meeting, records it and writes the transcript.'
            : `For a class that already happened. ${data.transcribes ? 'We transcribe the file, then you' : 'You'} review the class before students see it.`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <form
          id="new-recorded-class-form"
          noValidate
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {formError && <Alert tone="danger">{formError}</Alert>}
          {mode === 'link' ? (
            <Field label="Meeting link" required hint={linkHint} error={errors.meetingUrl}>
              <Input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://meet.google.com/abc-defg-hij"
                inputMode="url"
                autoFocus
                className="font-mono"
              />
            </Field>
          ) : (
            <Field label="Recording" required error={errors.file}>
              <FileDropzone
                files={files}
                onFilesChange={setFiles}
                accept="video/*,audio/*"
                maxSize={data.maxBytes}
                maxFiles={1}
                multiple={false}
                title="Drop a video or audio file, or click to browse"
                description={`MP4, MOV, WebM, MP3, M4A or WAV · up to ${formatBytes(data.maxBytes)}`}
              />
            </Field>
          )}
          <Field label="For which batch?" error={errors.batchIds}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Batches">
              {data.batches.length === 0 && (
                <span className="text-small text-ink-3">No batches yet. Choose students below.</span>
              )}
              {data.batches.map((b) => (
                <Chip
                  key={b.id}
                  selected={batchIds.includes(b.id)}
                  icon={batchIds.includes(b.id) ? <Check aria-hidden /> : <Users aria-hidden />}
                  onClick={() => toggleBatch(b.id)}
                >
                  {b.name} · {b.studentIds.length}
                </Chip>
              ))}
            </div>
          </Field>
          {data.syllabus && (
            <SubjectChapterPicker
              subjects={data.syllabus.subjects}
              value={subject}
              preferredSubjectIds={batchIds.flatMap((b) => data.syllabus?.batchSubjects[b] ?? [])}
              onValueChange={setSubject}
              errors={{ subjectId: errors.subjectId, chapterId: errors.chapterId }}
            />
          )}
          <div className={mode === 'upload' ? 'grid grid-cols-2 gap-3 max-sm:grid-cols-1' : 'grid'}>
            <Field
              label="Class title"
              optional
              hint={mode === 'upload' ? 'Leave blank to use the file name.' : 'Leave blank to name it by date.'}
              error={errors.title}
            >
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
            </Field>
            {mode === 'upload' && (
              <Field label="Date of the class" required error={errors.date}>
                <DatePicker
                  locale="en-IN"
                  value={dateOf(date)}
                  max={dateOf(data.today)}
                  onValueChange={(d) => d && setDate(keyOf(d))}
                />
              </Field>
            )}
          </div>
          <Field
            label={mode === 'link' ? 'Expected students' : 'Students in this class'}
            info="Attendance is matched against these students, and they see the class when you share it."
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
              searchPlaceholder="Search by name or email"
              maxVisibleChips={6}
            />
          </Field>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          type="submit"
          form="new-recorded-class-form"
          loading={pending}
          loadingText={mode === 'link' ? 'Sending…' : 'Uploading…'}
          iconLeft={mode === 'link' ? <Bot aria-hidden /> : <Upload aria-hidden />}
        >
          {mode === 'link' ? 'Send the recorder' : 'Upload and process'}
        </Button>
      </DialogFooter>
    </>
  );
}
