'use client';

import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Combobox,
  Field,
  FileDropzone,
  IconButton,
  Input,
  Markdown,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import type { ContentBody, ContentSection, ContentType } from '@/db/schema/content';
import { useAction } from '@/lib/actions/use-action';
import { type DifficultyChoice } from '@/features/difficulty';
import { DifficultyField } from '@/features/difficulty/ui';
import { createItemAction, updateItemAction } from '../actions';
import { CONTENT_TYPE_META } from '../lib/content-types';
import type { ClassDTO, LibraryFlags, SyllabusDTO } from './types';

type EditableType = Exclude<ContentType, 'quiz'>;
type EditableBody = Exclude<ContentBody, { type: 'quiz' }>;
type Card = { front: string; back: string; topicId?: string | null };
type Problem = { prompt: string; hint?: string; solution?: string };

export interface ItemEditorValues {
  title: string;
  description: string | null;
  classId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  difficulty: 'easy' | 'medium' | 'hard' | null;
  body: ContentBody | null;
  fileId: string | null;
  fileName: string | null;
}

export interface ItemEditorProps {
  mode: 'create' | 'edit';
  itemId?: string;
  type: EditableType;
  orgId: string;
  initial: ItemEditorValues;
  flags: LibraryFlags;
  syllabus: SyllabusDTO;
  classes: ClassDTO[];
}

const NONE = '__none';
const MAX_UPLOAD = 200 * 1024 * 1024;

function isEditable(b: ContentBody): b is EditableBody {
  return b.type !== 'quiz';
}

function emptyBody(type: EditableType): EditableBody {
  switch (type) {
    case 'notes':
    case 'cheatsheet':
    case 'case_study':
      return { type, sections: [{ heading: '', body: '' }] };
    case 'flashcards':
      return { type, cards: [{ front: '', back: '' }] };
    case 'practice':
      return { type, problems: [{ prompt: '' }] };
    case 'file':
      return { type };
    case 'link':
      return { type, url: '' };
  }
}

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  const a = next[i] as T;
  next[i] = next[j] as T;
  next[j] = a;
  return next;
}

/** Row tools: move up / down, duplicate, delete. */
function RowTools({
  index,
  length,
  noun,
  onMove,
  onCopy,
  onDelete,
}: {
  index: number;
  length: number;
  noun: string;
  onMove: (d: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <IconButton
        size="sm"
        label={`Move ${noun} ${index + 1} up`}
        icon={<ArrowUp />}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      />
      <IconButton
        size="sm"
        label={`Move ${noun} ${index + 1} down`}
        icon={<ArrowDown />}
        disabled={index === length - 1}
        onClick={() => onMove(1)}
      />
      <IconButton size="sm" label={`Duplicate ${noun} ${index + 1}`} icon={<Copy />} onClick={onCopy} />
      <IconButton
        size="sm"
        variant="danger"
        label={`Delete ${noun} ${index + 1}`}
        icon={<Trash2 />}
        disabled={length <= 1}
        onClick={onDelete}
      />
    </div>
  );
}

function SectionsEditor({
  sections,
  onChange,
}: {
  sections: ContentSection[];
  onChange: (s: ContentSection[]) => void;
}) {
  return (
    <div className="grid gap-3">
      {sections.map((s, i) => (
        <Card key={i} variant="soft" padding="sm" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="eyebrow">Section {i + 1}</span>
            <RowTools
              index={i}
              length={sections.length}
              noun="section"
              onMove={(d) => onChange(move(sections, i, d))}
              onCopy={() => onChange([...sections.slice(0, i + 1), { ...s }, ...sections.slice(i + 1)])}
              onDelete={() => onChange(sections.filter((_, k) => k !== i))}
            />
          </div>
          <Field label="Heading" hideLabel>
            <Input
              value={s.heading}
              placeholder="Section heading"
              onChange={(e) =>
                onChange(sections.map((x, k) => (k === i ? { ...x, heading: e.target.value } : x)))
              }
            />
          </Field>
          <Tabs defaultValue="write" variant="pill">
            <TabsList aria-label={`Section ${i + 1} editor`}>
              <TabsTrigger value="write">Write</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="write">
              <Field
                label={`Section ${i + 1} text`}
                hideLabel
                hint="Markdown works: **bold**, lists, `code`, tables."
              >
                <Textarea
                  value={s.body}
                  minRows={5}
                  maxRows={24}
                  maxLength={20_000}
                  onChange={(e) =>
                    onChange(sections.map((x, k) => (k === i ? { ...x, body: e.target.value } : x)))
                  }
                />
              </Field>
            </TabsContent>
            <TabsContent value="preview">
              <div className="min-h-24 rounded-sm border border-line bg-surface p-3">
                {s.body.trim() ? (
                  <Markdown headingOffset={3}>{s.body}</Markdown>
                ) : (
                  <p className="text-small text-ink-3">Nothing to preview yet.</p>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </Card>
      ))}
      <Button
        iconLeft={<Plus aria-hidden />}
        onClick={() => onChange([...sections, { heading: '', body: '' }])}
        className="justify-self-start"
      >
        Add section
      </Button>
    </div>
  );
}

function CardsEditor({
  cards,
  onChange,
  errors,
}: {
  cards: Card[];
  onChange: (c: Card[]) => void;
  errors: Record<string, string>;
}) {
  return (
    <div className="grid gap-3">
      {cards.map((c, i) => (
        <Card key={i} variant="soft" padding="sm" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="eyebrow">Card {i + 1}</span>
            <RowTools
              index={i}
              length={cards.length}
              noun="card"
              onMove={(d) => onChange(move(cards, i, d))}
              onCopy={() => onChange([...cards.slice(0, i + 1), { ...c }, ...cards.slice(i + 1)])}
              onDelete={() => onChange(cards.filter((_, k) => k !== i))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Front" error={errors[`body.cards.${i}.front`]}>
              <Textarea
                value={c.front}
                minRows={2}
                maxLength={500}
                placeholder="Term or question"
                onChange={(e) =>
                  onChange(cards.map((x, k) => (k === i ? { ...x, front: e.target.value } : x)))
                }
              />
            </Field>
            <Field label="Back" error={errors[`body.cards.${i}.back`]}>
              <Textarea
                value={c.back}
                minRows={2}
                maxLength={2_000}
                placeholder="Meaning or answer"
                onChange={(e) =>
                  onChange(cards.map((x, k) => (k === i ? { ...x, back: e.target.value } : x)))
                }
              />
            </Field>
          </div>
        </Card>
      ))}
      <Button
        iconLeft={<Plus aria-hidden />}
        onClick={() => onChange([...cards, { front: '', back: '' }])}
        className="justify-self-start"
      >
        Add card
      </Button>
    </div>
  );
}

function ProblemsEditor({
  problems,
  onChange,
  errors,
}: {
  problems: Problem[];
  onChange: (p: Problem[]) => void;
  errors: Record<string, string>;
}) {
  const set = (i: number, patch: Partial<Problem>) =>
    onChange(problems.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div className="grid gap-3">
      {problems.map((p, i) => (
        <Card key={i} variant="soft" padding="sm" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="eyebrow">Problem {i + 1}</span>
            <RowTools
              index={i}
              length={problems.length}
              noun="problem"
              onMove={(d) => onChange(move(problems, i, d))}
              onCopy={() => onChange([...problems.slice(0, i + 1), { ...p }, ...problems.slice(i + 1)])}
              onDelete={() => onChange(problems.filter((_, k) => k !== i))}
            />
          </div>
          <Field label="Problem" error={errors[`body.problems.${i}.prompt`]} hint="Markdown works.">
            <Textarea
              value={p.prompt}
              minRows={3}
              maxLength={5_000}
              onChange={(e) => set(i, { prompt: e.target.value })}
            />
          </Field>
          <Field label="Hint" optional>
            <Input
              value={p.hint ?? ''}
              maxLength={2_000}
              onChange={(e) => set(i, { hint: e.target.value || undefined })}
            />
          </Field>
          <Field label="Worked answer" optional hint="Students see it after they choose “Show answer”.">
            <Textarea
              value={p.solution ?? ''}
              minRows={3}
              maxLength={10_000}
              onChange={(e) => set(i, { solution: e.target.value || undefined })}
            />
          </Field>
        </Card>
      ))}
      <Button
        iconLeft={<Plus aria-hidden />}
        onClick={() => onChange([...problems, { prompt: '' }])}
        className="justify-self-start"
      >
        Add problem
      </Button>
    </div>
  );
}

/** Uploads a file: presigned PUT, then confirm. Returns the file id. */
async function uploadFile(orgId: string, file: File, onProgress: (p: number) => void): Promise<string> {
  const res = await fetch('/api/files/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      orgId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      purpose: 'content',
      feature: 'content_library',
    }),
  });
  const json = (await res.json().catch(() => null)) as
    | {
        ok: true;
        data: { fileId: string; uploadUrl: string; method?: string; headers?: Record<string, string> };
      }
    | { ok: false; error: { message: string } }
    | null;
  if (!json || !json.ok) throw new Error(json && !json.ok ? json.error.message : 'Couldn’t start the upload');
  const { fileId, uploadUrl, method, headers } = json.data;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method ?? 'PUT', uploadUrl);
    for (const [k, v] of Object.entries(headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error('The upload failed. Try again.')));
    xhr.onerror = () => reject(new Error('The upload failed. Check your connection and try again.'));
    xhr.send(file);
  });
  const confirm = await fetch(`/api/files/${fileId}`, { method: 'PATCH' });
  if (!confirm.ok) throw new Error('The upload didn’t finish. Try again.');
  return fileId;
}

/**
 * Editor for every non-quiz type: notes / cheat sheets / case studies (Markdown sections with preview), flashcards,
 * practice sets, uploaded files and links, plus title, where it sits (class or syllabus) and difficulty.
 */
export function ItemEditor({
  mode,
  itemId,
  type,
  orgId,
  initial,
  flags,
  syllabus,
  classes,
}: ItemEditorProps) {
  const router = useRouter();
  const meta = CONTENT_TYPE_META[type];
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description ?? '');
  const [classId, setClassId] = useState<string | null>(initial.classId);
  const [subjectId, setSubjectId] = useState<string | null>(initial.subjectId);
  const [chapterId, setChapterId] = useState<string | null>(initial.chapterId);
  const [topicIds, setTopicIds] = useState<string[]>(initial.topicIds);
  const [difficulty, setDifficulty] = useState<DifficultyChoice | null>(initial.difficulty);
  const [body, setBody] = useState<EditableBody>(
    initial.body && isEditable(initial.body) && initial.body.type === type ? initial.body : emptyBody(type),
  );
  const [fileId, setFileId] = useState<string | null>(initial.fileId);
  const [files, setFiles] = useState<DropzoneFile[]>(
    initial.fileId && initial.fileName
      ? [{ id: initial.fileId, name: initial.fileName, size: 0, status: 'done' }]
      : [],
  );
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const onDone = (id: string, asDraft: boolean) => {
    toast.success(asDraft ? 'Saved as draft' : `${meta.label} saved`);
    router.push(`/teach/library/${id}`);
    router.refresh();
  };
  const onError = (e: { message: string; fieldErrors?: Record<string, string[]> }) => {
    const fe: Record<string, string> = {};
    for (const [k, v] of Object.entries(e.fieldErrors ?? {})) if (v[0]) fe[k] = v[0];
    setErrors(fe);
    setFormError(Object.keys(fe).length ? 'Fix the highlighted fields and save again.' : e.message);
    toast.error(e.message || 'Couldn’t save');
  };
  const create = useAction(createItemAction, { onError });
  const update = useAction(updateItemAction, { onError });

  const subject = syllabus.subjects.find((s) => s.id === subjectId);
  const chapter = subject?.chapters.find((c) => c.id === chapterId);
  const topicOptions = (chapter?.topics ?? subject?.chapters.flatMap((c) => c.topics) ?? []).map((t) => ({
    value: t.id,
    label: t.name,
  }));

  const onFiles = async (next: DropzoneFile[]) => {
    const added = next.find((f) => f.file && f.status !== 'done' && f.status !== 'uploading');
    if (!added?.file) {
      setFiles(next);
      if (next.length === 0) setFileId(null);
      return;
    }
    const file = added.file;
    setFiles([{ ...added, status: 'uploading', progress: 0 }]);
    setUploading(true);
    try {
      const id = await uploadFile(orgId, file, (p) =>
        setFiles([{ ...added, status: 'uploading', progress: p }]),
      );
      setFileId(id);
      setFiles([{ ...added, id, status: 'done', progress: 100 }]);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      const message = e instanceof Error ? e.message : 'The upload failed';
      setFiles([{ ...added, status: 'error', error: message }]);
      toast.error(message);
    } finally {
      setUploading(false);
    }
  };

  const save = (asDraft: boolean) => {
    setErrors({});
    setFormError(null);
    const payload = {
      title,
      description: description.trim() || null,
      classId,
      subjectId,
      chapterId,
      topicIds,
      difficulty: difficulty === 'mixed' ? null : difficulty,
      status: asDraft ? ('draft' as const) : ('ready' as const),
      body,
      fileId: type === 'file' ? fileId : null,
    };
    if (mode === 'edit' && itemId) {
      void update.execute({ ...payload, itemId }).then((r) => r.ok && onDone(r.data.id, asDraft));
    } else {
      void create.execute(payload).then((r) => r.ok && onDone(r.data.id, asDraft));
    }
  };

  const pending = create.isPending || update.isPending;
  const bodyError = errors.body ?? errors['body.sections'] ?? errors['body.cards'] ?? errors['body.problems'];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="grid min-w-0 content-start gap-5">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <Card>
          <CardHeader title="Details" />
          <CardBody className="grid gap-4">
            <Field label="Title" required error={errors.title}>
              <Input
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`e.g. ${meta.label} · Graph traversals`}
              />
            </Field>
            <Field label="Note for students" optional>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                minRows={2}
                maxLength={2_000}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={type === 'file' ? 'File' : type === 'link' ? 'Link' : meta.label}
            info={
              type === 'flashcards'
                ? 'Students flip each card and mark whether they knew it.'
                : type === 'practice'
                  ? 'Students work through the problems; hints and answers stay hidden until they ask.'
                  : undefined
            }
          />
          <CardBody className="grid gap-4">
            {bodyError ? <p className="text-small text-danger">{bodyError}</p> : null}
            {body.type === 'notes' || body.type === 'cheatsheet' || body.type === 'case_study' ? (
              <SectionsEditor
                sections={body.sections}
                onChange={(sections) => setBody({ ...body, sections })}
              />
            ) : null}
            {body.type === 'flashcards' ? (
              <CardsEditor
                cards={body.cards}
                errors={errors}
                onChange={(cards) => setBody({ ...body, cards })}
              />
            ) : null}
            {body.type === 'practice' ? (
              <ProblemsEditor
                problems={body.problems}
                errors={errors}
                onChange={(problems) => setBody({ ...body, problems })}
              />
            ) : null}
            {body.type === 'file' ? (
              <>
                <Field label="File" error={errors.fileId}>
                  <FileDropzone
                    files={files}
                    onFilesChange={(f) => void onFiles(f)}
                    maxFiles={1}
                    multiple={false}
                    maxSize={MAX_UPLOAD}
                    title="Drop a file here or browse"
                    description="PDF, slides, documents, images, audio or video — up to 200 MB"
                    onReject={(errs) => toast.error(errs[0] ?? 'This file can’t be uploaded')}
                  />
                </Field>
                <Field label="What it is" optional>
                  <Textarea
                    value={body.note ?? ''}
                    minRows={2}
                    maxLength={2_000}
                    onChange={(e) => setBody({ ...body, note: e.target.value || undefined })}
                  />
                </Field>
              </>
            ) : null}
            {body.type === 'link' ? (
              <>
                <Field label="Web address" required error={errors['body.url']}>
                  <Input
                    type="url"
                    value={body.url}
                    placeholder="https://"
                    onChange={(e) => setBody({ ...body, url: e.target.value })}
                  />
                </Field>
                <Field label="What to look at" optional>
                  <Textarea
                    value={body.note ?? ''}
                    minRows={2}
                    maxLength={2_000}
                    onChange={(e) => setBody({ ...body, note: e.target.value || undefined })}
                  />
                </Field>
              </>
            ) : null}
          </CardBody>
        </Card>
      </div>

      <aside className="grid content-start gap-5">
        <Card>
          <CardHeader
            title="Where it goes"
            info="Students see it with this class, and it's filed under these topics in your library."
          />
          <CardBody className="grid gap-4">
            <Field label="Class" optional error={errors.classId}>
              <Select
                value={classId ?? NONE}
                onValueChange={(v) => {
                  const c = classes.find((x) => x.id === v);
                  setClassId(c ? c.id : null);
                  if (c?.subjectId) setSubjectId(c.subjectId);
                  if (c?.chapterId) setChapterId(c.chapterId);
                  if (c && c.topicIds.length && topicIds.length === 0) setTopicIds(c.topicIds);
                }}
                options={[
                  { value: NONE, label: 'Library only' },
                  ...classes.map((c) => ({ value: c.id, label: c.title })),
                ]}
              />
            </Field>
            {syllabus.subjects.length ? (
              <>
                <Field label="Subject" optional error={errors.subjectId}>
                  <Select
                    value={subjectId ?? NONE}
                    onValueChange={(v) => {
                      const s = syllabus.subjects.find((x) => x.id === v);
                      setSubjectId(s ? s.id : null);
                      setChapterId(s?.chapters[0]?.id ?? null);
                      setTopicIds([]);
                    }}
                    options={[
                      { value: NONE, label: 'Not linked' },
                      ...syllabus.subjects.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                  />
                </Field>
                {subject ? (
                  <Field label="Chapter" optional error={errors.chapterId}>
                    <Select
                      value={chapterId ?? NONE}
                      onValueChange={(v) => {
                        setChapterId(v === NONE ? null : v);
                        setTopicIds([]);
                      }}
                      options={[
                        { value: NONE, label: 'Any chapter' },
                        ...subject.chapters.map((c) => ({ value: c.id, label: c.name })),
                      ]}
                    />
                  </Field>
                ) : null}
                {subject ? (
                  <Field label="Topics" optional error={errors.topicIds}>
                    <Combobox
                      multiple
                      options={topicOptions}
                      value={topicIds}
                      onValueChange={setTopicIds}
                      placeholder="Pick topics"
                    />
                  </Field>
                ) : null}
              </>
            ) : null}
            <DifficultyField
              enabled={flags.difficultyOn && meta.itemDifficulty}
              value={difficulty}
              onValueChange={setDifficulty}
              info="Students see the level next to the item. It also feeds the score-by-difficulty view."
            />
          </CardBody>
        </Card>
        <div className="sticky bottom-[calc(12px+var(--mob-bottom))] grid gap-2 rounded-md border border-line bg-surface p-3 shadow-sm">
          <Button variant="primary" loading={pending} disabled={uploading} onClick={() => save(false)}>
            Save {meta.label.toLowerCase()}
          </Button>
          <Button loading={pending} disabled={uploading} onClick={() => save(true)}>
            Save as draft
          </Button>
          <Button variant="ghost" onClick={() => router.back()}>
            Back without saving
          </Button>
        </div>
      </aside>
    </div>
  );
}
