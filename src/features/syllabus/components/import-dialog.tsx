'use client';

import { useState } from 'react';
import { FileText, Sparkles } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Callout,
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
  SegmentedControl,
  Select,
  Spinner,
  Textarea,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { proposeImportAction } from '../actions';
import { extractSyllabusText, MAX_SYLLABUS_FILE_BYTES } from '../lib/extract-text';
import type { OutlineDiff } from '../lib/outline';
import { uploadSyllabusScan } from './upload-scan';

type Source = 'text' | 'file' | 'subject';
const NEW = '__new';

export interface ImportResult {
  subjectId: string | null;
  subjectName: string;
  diff: OutlineDiff;
}

/**
 * "Import with AI": paste text, upload a PDF / Word / text file (read in the browser; scanned PDFs and photos are
 * uploaded and read by the AI), or draft from the subject name.
 * Shows the proposed outline against the current one (new vs already there) before anything changes.
 */
interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjects: { id: string; name: string; canEdit: boolean }[];
  defaultSubjectId: string | null;
  defaultSource?: Source;
  onApply: (result: ImportResult) => Promise<void> | void;
}

export function ImportDialog(props: ImportDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent size="lg">{props.open && <ImportFlow {...props} />}</DialogContent>
    </Dialog>
  );
}

function ImportFlow({
  onOpenChange,
  subjects,
  defaultSubjectId,
  defaultSource = 'text',
  onApply,
}: ImportDialogProps) {
  const editable = subjects.filter((s) => s.canEdit);
  const [target, setTarget] = useState(
    defaultSubjectId && editable.some((s) => s.id === defaultSubjectId) ? defaultSubjectId : NEW,
  );
  const [newName, setNewName] = useState('');
  const [source, setSource] = useState<Source>(defaultSource);
  const [text, setText] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  /** A scanned PDF or photo the AI reads directly (uploaded). */
  const [scan, setScan] = useState<{ fileId: string; kind: 'pdf' | 'image' } | null>(null);

  async function onFiles(next: DropzoneFile[]) {
    const added = next.find((f) => f.file && !files.some((x) => x.id === f.id));
    setFiles(next);
    setScan(null);
    if (!next.length) setText('');
    if (!added?.file) return;
    setReading(true);
    const r = await extractSyllabusText(added.file);
    if (!r.ok && r.reason === 'scan') {
      const file = added.file;
      setFiles(next.map((f) => (f.id === added.id ? { ...f, status: 'uploading', progress: 30 } : f)));
      try {
        const fileId = await uploadSyllabusScan(file, r.mimeType);
        setScan({ fileId, kind: r.kind });
        setText('');
        setErrors({});
        setFiles(next.map((f) => (f.id === added.id ? { ...f, status: 'done', progress: 100 } : f)));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Couldn’t upload the file. Try again.';
        setFiles(next.map((f) => (f.id === added.id ? { ...f, status: 'error', error: message } : f)));
        setErrors({ text: message });
      } finally {
        setReading(false);
      }
      return;
    }
    setReading(false);
    if (!r.ok) {
      setFiles(next.map((f) => (f.id === added.id ? { ...f, status: 'error', error: r.message } : f)));
      setErrors({ text: r.message });
      return;
    }
    setFiles(next.map((f) => (f.id === added.id ? { ...f, status: 'done', progress: 100 } : f)));
    setText(r.text);
    setErrors({});
  }

  async function read() {
    const local: Record<string, string> = {};
    if (target === NEW && !newName.trim()) local.subjectName = 'Name the new subject.';
    if (source !== 'subject' && text.trim().length < 20 && !(source === 'file' && scan))
      local.text =
        source === 'file'
          ? 'Upload a file with the syllabus text.'
          : 'Paste the syllabus text (at least a few lines).';
    if (Object.keys(local).length) return setErrors(local);
    setBusy(true);
    const r = await proposeImportAction({
      subjectId: target === NEW ? undefined : target,
      subjectName: target === NEW ? newName.trim() : undefined,
      source,
      text: source === 'subject' || (source === 'file' && scan) ? '' : text,
      notes: notes || undefined,
      ...(source === 'file' && scan ? { fileId: scan.fileId } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!r) return toast.error("Couldn't reach Debrief. Try again.");
    if (!r.ok) {
      const fe = Object.fromEntries(
        Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k === 'file' ? 'text' : k, v[0]]),
      );
      setErrors(fe);
      // The scan is gone or unusable: ask for it again.
      if (r.error.fieldErrors?.file || r.error.code === 'NOT_FOUND') setScan(null);
      if (!Object.keys(fe).length) toast.error(r.error.message);
      return;
    }
    setResult({
      subjectId: r.data.subjectId,
      subjectName: target === NEW ? newName.trim() : r.data.subjectName,
      diff: r.data.diff,
    });
  }

  async function apply() {
    if (!result) return;
    setApplying(true);
    try {
      await onApply(result);
      onOpenChange(false);
    } finally {
      setApplying(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{result ? 'Check the outline' : 'Import a syllabus with AI'}</DialogTitle>
        <DialogDescription>
          {result
            ? 'Nothing is saved yet. New chapters and topics are added to your outline; what you already have stays.'
            : 'Paste your syllabus or upload it. AI turns it into chapters and topics you can edit before saving.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4">
        {!result ? (
          <>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <Field label="Subject">
                <Select
                  value={target}
                  onValueChange={setTarget}
                  options={[
                    ...editable.map((s) => ({ value: s.id, label: s.name })),
                    { value: NEW, label: 'New subject…' },
                  ]}
                />
              </Field>
              {target === NEW && (
                <Field label="New subject name" required error={errors.subjectName}>
                  <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Organic Chemistry"
                    maxLength={160}
                  />
                </Field>
              )}
            </div>
            <SegmentedControl<Source>
              aria-label="Source"
              value={source}
              onValueChange={setSource}
              options={[
                { value: 'text', label: 'Paste text' },
                { value: 'file', label: 'Upload a file' },
                { value: 'subject', label: 'Draft from the subject' },
              ]}
            />
            {source === 'text' && (
              <Field
                label="Syllabus text"
                error={errors.text}
                hint="Units, chapters and topics as they appear in your syllabus. Up to about 40,000 characters."
              >
                <Textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  minRows={8}
                  maxRows={16}
                  placeholder={
                    'Unit 1: Graphs\n- BFS and the visited set\n- DFS and its uses\nUnit 2: Shortest paths\n- Dijkstra'
                  }
                />
              </Field>
            )}
            {source === 'file' && (
              <div className="grid gap-2">
                <FileDropzone
                  files={files}
                  onFilesChange={(f) => void onFiles(f)}
                  accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,text/plain,application/pdf,image/png,image/jpeg,image/webp"
                  maxSize={MAX_SYLLABUS_FILE_BYTES}
                  maxFiles={1}
                  title="Drop a PDF, Word (.docx), text file or a photo"
                  description="Text files are read on your device and only the text is sent. Scanned PDFs and photos (up to 8 MB) are uploaded so AI can read the pages."
                />
                {reading && (
                  <p className="flex items-center gap-2 text-small text-ink-2">
                    <Spinner /> Reading the file…
                  </p>
                )}
                {errors.text && <Alert tone="warning">{errors.text}</Alert>}
                {scan && !errors.text && (
                  <p className="flex items-center gap-2 text-small text-ink-2">
                    <FileText aria-hidden className="size-4" />
                    {scan.kind === 'pdf'
                      ? 'Scanned PDF uploaded. AI will read the pages.'
                      : 'Photo uploaded. AI will read the page.'}
                  </p>
                )}
                {text && !scan && !errors.text && (
                  <p className="flex items-center gap-2 text-small text-ink-2">
                    <FileText aria-hidden className="size-4" /> {text.length.toLocaleString('en-IN')}{' '}
                    characters of text found.
                  </p>
                )}
              </div>
            )}
            {source === 'subject' && (
              <Callout tone="ai" icon={<Sparkles aria-hidden />}>
                AI drafts a typical outline for this subject. Add the exam or board below for a closer match.
              </Callout>
            )}
            <Field
              label="Exam, board or notes"
              optional
              hint="For example “JEE Main 2027” or “CBSE Class 10”."
            >
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
            </Field>
          </>
        ) : (
          <DiffView diff={result.diff} />
        )}
      </DialogBody>
      <DialogFooter>
        {result ? (
          <>
            <Button onClick={() => setResult(null)}>Back</Button>
            <Button variant="primary" loading={applying} onClick={() => void apply()}>
              {result.subjectId ? 'Add to outline' : `Create ${result.subjectName}`}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              loadingText="Reading the syllabus…"
              iconLeft={<Sparkles aria-hidden />}
              onClick={() => void read()}
              disabled={reading}
            >
              {source === 'subject' ? 'Draft with AI' : 'Read with AI'}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}

function DiffView({ diff }: { diff: OutlineDiff }) {
  return (
    <div className="grid gap-3">
      <p className="text-small text-ink-2">
        {diff.newChapters} new chapter{diff.newChapters === 1 ? '' : 's'} · {diff.newTopics} new topic
        {diff.newTopics === 1 ? '' : 's'} · {diff.existingTopics} already in your outline
      </p>
      <ol className="grid gap-3">
        {diff.chapters.map((c, i) => (
          <li key={`${c.name}-${i}`} className="rounded-md border border-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-h4 text-ink">
                {i + 1}. {c.name}
              </span>
              <Badge tone={c.status === 'new' ? 'accent' : 'neutral'}>
                {c.status === 'new' ? 'New chapter' : 'Already there'}
              </Badge>
            </div>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {c.topics.map((t) => (
                <li key={t.name}>
                  <Badge
                    tone={t.status === 'new' ? 'success' : 'neutral'}
                    variant={t.status === 'new' ? 'soft' : 'outline'}
                  >
                    {t.status === 'new' ? '+ ' : ''}
                    {t.name}
                  </Badge>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {diff.untouched.length > 0 && (
        <p className="text-caption text-ink-3">Kept as they are: {diff.untouched.join(', ')}.</p>
      )}
    </div>
  );
}
