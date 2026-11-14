'use client';

import { Pencil, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Cluster,
  Field,
  FileDropzone,
  Stack,
  Textarea,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import type { SubmissionFileKind, SubmissionStatus } from '@/db/schema/assessments';
import { markOpenedAction, submitWorkAction } from '../../actions';
import { acceptFor, fileLimitErrors } from '../../policy';
import { FileChip } from './file-chip';
import { RegradeDialog } from './regrade-dialog';
import { uploadSubmissionFile } from './upload';

export interface SubmissionPanelProps {
  assignmentId: string;
  teacherName: string;
  allowText: boolean;
  allowFiles: boolean;
  limits: { allowFiles: boolean; maxFiles: number; maxFileMb: number; fileKinds: SubmissionFileKind[] };
  limitsText: string | null;
  window: { open: boolean; late: boolean; message: string | null };
  submission: {
    status: SubmissionStatus;
    text: string;
    files: { id: string; filename: string; sizeBytes: number; mimeType: string }[];
    submittedAgo: string;
    late: boolean;
    attempts: number;
  } | null;
  needsOpen: boolean;
  returnedFeedback: string | null;
  grade: {
    scoreLabel: string;
    feedback: string;
    penaltyPct: number;
    rawLabel: string | null;
    regradePending: boolean;
  } | null;
}

/** Uploaded file ids keyed by the dropzone row id (existing files use their file id as the row id). */
type Uploaded = Record<string, string>;

/** The student's side of an assignment: their submission, grade and feedback, and the submit/resubmit form. */
export function SubmissionPanel(props: SubmissionPanelProps) {
  const { assignmentId, submission, grade, window } = props;
  const router = useRouter();
  const graded = grade !== null;
  const canEdit = window.open && !graded;
  const [editing, setEditing] = useState(submission === null || submission.status === 'returned');
  const opened = useRef(false);
  const markOpened = useAction(markOpenedAction, { silent: true });

  useEffect(() => {
    if (!props.needsOpen || opened.current) return;
    opened.current = true;
    void markOpened.execute({ assignmentId });
  }, [props.needsOpen, assignmentId, markOpened]);

  return (
    <Stack gap="lg">
      {grade && (
        <Card variant="soft">
          <Stack gap="sm">
            <Cluster justify="between" align="center">
              <h2 className="text-h3">Graded {grade.scoreLabel}</h2>
              {grade.regradePending ? (
                <span className="text-small text-ink-3">You asked for a regrade. Your teacher will take another look.</span>
              ) : (
                <RegradeDialog assignmentId={assignmentId} />
              )}
            </Cluster>
            {grade.penaltyPct > 0 && grade.rawLabel && (
              <p className="text-small text-ink-3">
                Marked {grade.rawLabel} before the late penalty ({grade.penaltyPct}% off).
              </p>
            )}
            {grade.feedback ? (
              <p className="text-body whitespace-pre-wrap text-ink-2">
                <span className="font-semibold text-ink">Feedback: </span>
                {grade.feedback}
              </p>
            ) : (
              <p className="text-small text-ink-3">No written feedback.</p>
            )}
          </Stack>
        </Card>
      )}

      {props.returnedFeedback !== null && (
        <Alert tone="warning" title="Your teacher returned this for a redo">
          {props.returnedFeedback || 'Read your teacher’s notes, then hand it in again.'}
        </Alert>
      )}

      {submission && !editing && (
        <Card>
          <Stack gap="md">
            <Cluster justify="between" align="center">
              <span className="eyebrow">
                Your submission · {submission.submittedAgo}
                {submission.late ? ' · late' : ''}
              </span>
              {canEdit && (
                <Button size="sm" iconLeft={<Pencil aria-hidden />} onClick={() => setEditing(true)}>
                  Edit submission
                </Button>
              )}
            </Cluster>
            {submission.text ? (
              <p className="whitespace-pre-wrap rounded-sm bg-surface-2 p-3 text-body text-ink">{submission.text}</p>
            ) : null}
            {submission.files.length > 0 && (
              <Cluster gap="sm">
                {submission.files.map((f) => (
                  <FileChip key={f.id} id={f.id} filename={f.filename} sizeBytes={f.sizeBytes} />
                ))}
              </Cluster>
            )}
            {!graded && <p className="text-small text-ink-3">Handed in. Waiting for your teacher to mark it.</p>}
          </Stack>
        </Card>
      )}

      {editing && canEdit && (
        <SubmitForm
          {...props}
          onDone={() => {
            setEditing(false);
            router.refresh();
          }}
          onCancel={submission && submission.status !== 'returned' ? () => setEditing(false) : undefined}
        />
      )}

      {!window.open && !graded && window.message && (!submission || submission.status === 'returned') && (
        <Alert tone="warning" title="You can’t hand this in now">
          {window.message}
        </Alert>
      )}
    </Stack>
  );
}

function SubmitForm({
  assignmentId,
  teacherName,
  allowText,
  allowFiles,
  limits,
  limitsText,
  window,
  submission,
  onDone,
  onCancel,
}: SubmissionPanelProps & { onDone: () => void; onCancel?: () => void }) {
  const [text, setText] = useState(submission?.text ?? '');
  const [files, setFiles] = useState<DropzoneFile[]>(
    (submission?.files ?? []).map((f) => ({ id: f.id, name: f.filename, size: f.sizeBytes, status: 'done' })),
  );
  const [uploaded, setUploaded] = useState<Uploaded>(() =>
    Object.fromEntries((submission?.files ?? []).map((f) => [f.id, f.id])),
  );
  const [errors, setErrors] = useState<{ text?: string; file?: string; form?: string }>({});
  const submit = useAction(submitWorkAction, { silent: true });
  const resubmit = submission !== null;

  const setRow = (id: string, patch: Partial<DropzoneFile>) =>
    setFiles((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const startUpload = async (row: DropzoneFile) => {
    if (!row.file) return;
    const file = row.file;
    const problems = fileLimitErrors([{ filename: file.name, mimeType: file.type, sizeBytes: file.size }], limits);
    if (problems.length) {
      setRow(row.id, { status: 'error', error: problems[0] });
      return;
    }
    setRow(row.id, { status: 'uploading', progress: 0 });
    const result = await uploadSubmissionFile(assignmentId, file, (pct) => setRow(row.id, { progress: pct }));
    if (result.ok) {
      setUploaded((u) => ({ ...u, [row.id]: result.fileId }));
      setRow(row.id, { status: 'done', progress: 100 });
    } else {
      setRow(row.id, { status: 'error', error: result.message });
    }
  };

  const onFilesChange = (next: DropzoneFile[]) => {
    const added = next.filter((n) => !files.some((f) => f.id === n.id));
    setFiles(next);
    setUploaded((u) => Object.fromEntries(Object.entries(u).filter(([rowId]) => next.some((n) => n.id === rowId))));
    setErrors((e) => ({ ...e, file: undefined }));
    for (const row of added) void startUpload(row);
  };

  const uploading = files.some((f) => f.status === 'uploading' || f.status === 'queued');

  const onSubmit = async () => {
    const fileIds = files.flatMap((f) => (f.status === 'done' && uploaded[f.id] ? [uploaded[f.id] as string] : []));
    if (!text.trim() && fileIds.length === 0) {
      toast.warning('Type an answer or upload a file first');
      setErrors({ text: allowText ? 'Type an answer or upload a file first' : undefined, file: allowText ? undefined : 'Upload a file first' });
      return;
    }
    if (files.some((f) => f.status === 'error')) {
      setErrors({ file: 'Remove the files that didn’t upload, or try them again.' });
      return;
    }
    const res = await submit.execute({ assignmentId, text: allowText ? text : '', fileIds });
    if (!res.ok) {
      const fe = res.error.fieldErrors;
      const textErr = fe?.text?.[0];
      const fileErr = fe?.file?.[0] ?? fe?.fileIds?.[0];
      setErrors({ text: textErr, file: fileErr, form: textErr || fileErr ? undefined : res.error.message });
      toast.error(res.error.message || 'Couldn’t hand this in');
      return;
    }
    toast.success(`Submitted to ${res.data.teacherName || teacherName}`);
    setErrors({});
    onDone();
  };

  return (
    <Card>
      <CardHeader title="Your answer" titleAs="h2" />
      <Stack gap="md">
        {window.late && window.message && (
          <p className="text-small font-medium text-danger" role="note">
            {window.message}
          </p>
        )}
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        {allowText && (
          <Field label="Your answer" hideLabel error={errors.text}>
            <Textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (errors.text) setErrors((x) => ({ ...x, text: undefined }));
              }}
              placeholder="Type your answer"
              minRows={6}
              maxLength={50_000}
            />
          </Field>
        )}
        {allowFiles && (
          <Field label="Files" hideLabel={!allowText} error={errors.file}>
            <FileDropzone
              files={files}
              onFilesChange={onFilesChange}
              accept={acceptFor(limits.fileKinds)}
              maxSize={limits.maxFileMb * 1024 * 1024}
              maxFiles={limits.maxFiles}
              title={
                <>
                  <strong>Upload files</strong> or drop them here
                </>
              }
              description={limitsText ?? undefined}
            />
          </Field>
        )}
        <Cluster justify="end" gap="sm">
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} disabled={submit.isPending}>
              Cancel
            </Button>
          )}
          <Button
            variant="primary"
            iconLeft={<Send aria-hidden />}
            loading={submit.isPending}
            disabled={uploading}
            onClick={() => void onSubmit()}
          >
            {resubmit ? 'Resubmit' : 'Submit'}
          </Button>
        </Cluster>
        {uploading && <p className="text-small text-ink-3">Waiting for your files to finish uploading…</p>}
      </Stack>
    </Card>
  );
}
