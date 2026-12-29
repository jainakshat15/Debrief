'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import {
  archiveSubjectAction,
  batchCoverageAction,
  createSubjectAction,
  linkBatchesAction,
  saveOutlineAction,
  updateSubjectAction,
} from '../actions';
import { mergeOutline } from '../lib/outline';
import type { BatchCoverage, SyllabusSubject } from '../server/service';
import { aiHelpersOn } from '@/lib/features/catalog';
import { useFeatures } from '@/lib/features/client';
import { ImportDialog, type ImportResult } from './import-dialog';

interface DraftTopic {
  key: string;
  id?: string;
  name: string;
  fresh?: boolean;
}
interface DraftChapter {
  key: string;
  id?: string;
  name: string;
  fresh?: boolean;
  topics: DraftTopic[];
}

let seq = 0;
const k = () => `d${Date.now().toString(36)}${(seq++).toString(36)}`;

function toDraft(s: SyllabusSubject | undefined): DraftChapter[] {
  return (s?.chapters ?? []).map((c) => ({
    key: c.id,
    id: c.id,
    name: c.name,
    topics: c.topics.map((t) => ({ key: t.id, id: t.id, name: t.name })),
  }));
}

function sigOf(s: SyllabusSubject | undefined) {
  return `${s?.id ?? ''}:${JSON.stringify(s?.chapters ?? [])}`;
}

function sameOutline(a: DraftChapter[], b: DraftChapter[]) {
  const strip = (x: DraftChapter[]) =>
    JSON.stringify(x.map((c) => [c.id, c.name, c.topics.map((t) => [t.id, t.name])]));
  return strip(a) === strip(b);
}

function move<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/** The Syllabus page: subjects as tabs, the chapter/topic outline editor, batch links, AI import and coverage. */
export function SyllabusEditor({
  subjects,
  batches,
  initialSubjectId,
}: {
  subjects: SyllabusSubject[];
  batches: { id: string; name: string; color: string }[];
  initialSubjectId: string | null;
}) {
  const router = useRouter();
  const aiOn = aiHelpersOn(useFeatures());
  const [currentId, setCurrentId] = useState(initialSubjectId ?? subjects[0]?.id ?? null);
  const current = subjects.find((s) => s.id === currentId) ?? subjects[0];
  const [draft, setDraft] = useState<DraftChapter[]>(() => toDraft(current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState<null | 'text' | 'subject'>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [drag, setDrag] = useState<{ chapter: number; topic: number | null } | null>(null);
  const focusKey = useRef<string | null>(null);
  const setFocusKey = (key: string) => {
    focusKey.current = key;
  };

  // Reset the draft when the subject (or its saved outline) changes.
  const savedSignature = sigOf(current);
  const [seenSignature, setSeenSignature] = useState(savedSignature);
  if (seenSignature !== savedSignature) {
    setSeenSignature(savedSignature);
    setDraft(toDraft(current));
    setError(null);
  }
  // Focus a row that was just added (after it renders).
  useEffect(() => {
    if (!focusKey.current) return;
    document.querySelector<HTMLInputElement>(`[data-key="${focusKey.current}"]`)?.focus();
    focusKey.current = null;
  });

  const dirty = current ? !sameOutline(draft, toDraft(current)) : false;
  const editable = current?.canEdit ?? false;
  const topicsCount = draft.reduce((n, c) => n + c.topics.length, 0);

  function updateChapter(ci: number, fn: (c: DraftChapter) => DraftChapter) {
    setDraft((d) => d.map((c, i) => (i === ci ? fn(c) : c)));
  }

  async function save() {
    if (!current) return;
    const blank = draft.some((c) => !c.name.trim() || c.topics.some((t) => !t.name.trim()));
    if (blank) return setError('Every chapter and topic needs a name. Remove the empty ones.');
    setSaving(true);
    setError(null);
    const r = await saveOutlineAction({
      subjectId: current.id,
      chapters: draft.map((c) => ({
        id: c.id,
        name: c.name,
        topics: c.topics.map((t) => ({ id: t.id, name: t.name })),
      })),
    }).catch(() => null);
    setSaving(false);
    if (!r) return toast.error("Couldn't reach Debrief. Your changes are still here; try again.");
    if (!r.ok)
      return setError(
        r.error.fieldErrors
          ? (Object.values(r.error.fieldErrors)[0]?.[0] ?? r.error.message)
          : r.error.message,
      );
    toast.success(
      r.data.archived
        ? `Outline saved. ${r.data.archived} removed item${r.data.archived === 1 ? '' : 's'} archived.`
        : 'Outline saved',
    );
    router.refresh();
  }

  async function applyImport(result: ImportResult) {
    if (result.subjectId) {
      const target = subjects.find((s) => s.id === result.subjectId);
      if (result.subjectId !== current?.id) {
        setCurrentId(result.subjectId);
        setSeenSignature(sigOf(target));
      }
      const base = result.subjectId === current?.id ? draft : toDraft(target);
      const merged = mergeOutline(
        base.map((c) => ({
          id: c.id,
          name: c.name,
          topics: c.topics.map((t) => ({ id: t.id, name: t.name })),
        })),
        result.diff,
      );
      // Keep client keys for rows that existed.
      setDraft(
        merged.map((c) => {
          const prev = base.find((b) => (c.id ? b.id === c.id : false) || b.name === c.name);
          return {
            key: prev?.key ?? k(),
            id: c.id ?? prev?.id,
            name: c.name,
            fresh: !prev,
            topics: c.topics.map((t) => {
              const pt = prev?.topics.find((x) => (t.id ? x.id === t.id : x.name === t.name));
              return { key: pt?.key ?? k(), id: t.id ?? pt?.id, name: t.name, fresh: !pt };
            }),
          };
        }),
      );
      toast.info('Added to the outline. Check it, then save.');
      return;
    }
    const created = await createSubjectAction({ name: result.subjectName });
    if (!created.ok) {
      toast.error(created.error.fieldErrors?.name?.[0] ?? created.error.message);
      throw new Error(created.error.message);
    }
    const saved = await saveOutlineAction({
      subjectId: created.data.subjectId,
      chapters: result.diff.chapters.map((c) => ({
        name: c.name,
        topics: c.topics.map((t) => ({ name: t.name })),
      })),
    });
    if (!saved.ok) toast.error(saved.error.message);
    else toast.success(`${result.subjectName} created with ${saved.data.chapters} chapters`);
    setCurrentId(created.data.subjectId);
    router.refresh();
  }

  function onDrop(e: DragEvent, ci: number, ti: number | null) {
    e.preventDefault();
    if (!drag) return;
    setDraft((d) => {
      if (drag.topic === null && ti === null) return move(d, drag.chapter, ci);
      if (drag.topic === null) return d;
      const from = d[drag.chapter];
      const topic = from?.topics[drag.topic];
      if (!from || !topic) return d;
      const next = d.map((c) => ({ ...c, topics: [...c.topics] }));
      next[drag.chapter]?.topics.splice(drag.topic, 1);
      const target = next[ci];
      if (!target) return d;
      const at = ti === null ? target.topics.length : drag.chapter === ci && drag.topic < ti ? ti : ti;
      target.topics.splice(at, 0, topic);
      return next;
    });
    setDrag(null);
  }

  const header = (
    <PageHeader
      title="Syllabus"
      description="Subjects, chapters and topics for this workspace. Every class links to a chapter, and summaries and content link to topics."
      actions={
        <>
          {aiOn && (
            <Button iconLeft={<Sparkles aria-hidden />} onClick={() => setImportOpen('text')}>
              Import with AI
            </Button>
          )}
          <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={() => setNewOpen(true)}>
            New subject
          </Button>
        </>
      }
    />
  );
  const dialogs = (
    <>
      <ImportDialog
        open={importOpen !== null}
        onOpenChange={(o) => !o && setImportOpen(null)}
        subjects={subjects}
        defaultSubjectId={current?.id ?? null}
        defaultSource={importOpen ?? 'text'}
        onApply={applyImport}
      />
      <SubjectDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        batches={batches}
        onCreated={(id) => {
          setCurrentId(id);
          router.refresh();
        }}
      />
    </>
  );

  if (!current)
    return (
      <>
        {header}
        <Card>
          <EmptyState
            icon={<BookOpen aria-hidden />}
            title="No subjects yet"
            description={
              aiOn
                ? 'Add a subject, then its chapters and topics — or let AI read your syllabus.'
                : 'Add a subject, then its chapters and topics.'
            }
            action={
              aiOn ? (
                <Button
                  variant="primary"
                  iconLeft={<Sparkles aria-hidden />}
                  onClick={() => setImportOpen('text')}
                >
                  Import with AI
                </Button>
              ) : (
                <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={() => setNewOpen(true)}>
                  New subject
                </Button>
              )
            }
            secondaryAction={aiOn ? <Button onClick={() => setNewOpen(true)}>New subject</Button> : undefined}
          />
        </Card>
        {dialogs}
      </>
    );

  return (
    <>
      {header}
      {subjects.length > 1 && (
        <Tabs
          value={current.id}
          onValueChange={(v) =>
            dirty ? toast.warning('Save or discard your changes to this outline first') : setCurrentId(v)
          }
        >
          <TabsList aria-label="Subjects">
            {subjects.map((s) => (
              // One outline below follows the chosen subject (no separate panels).
              <TabsTrigger key={s.id} value={s.id} count={s.chapters.length} aria-controls="syllabus-outline">
                {s.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <Card id="syllabus-outline">
        <CardHeader
          titleAs="h2"
          title={current.name}
          description={`${draft.length} chapters · ${topicsCount} topics · by ${current.ownerName}`}
          actions={
            editable ? (
              <div className="flex flex-wrap items-center gap-2">
                {aiOn && (
                  <Button
                    iconLeft={<Sparkles aria-hidden />}
                    variant={draft.length ? 'secondary' : 'primary'}
                    onClick={() => setImportOpen(draft.length ? 'text' : 'subject')}
                  >
                    {draft.length ? 'Import more with AI' : 'Draft with AI'}
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      label={`More actions for ${current.name}`}
                      icon={<MoreHorizontal />}
                      variant="secondary"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem icon={<Pencil />} onSelect={() => setRenameOpen(true)}>
                      Rename subject
                    </DropdownMenuItem>
                    {aiOn && (
                      <DropdownMenuItem icon={<Upload />} onSelect={() => setImportOpen('text')}>
                        Import from text or a file
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem tone="danger" icon={<Archive />} onSelect={() => setArchiveOpen(true)}>
                      Archive subject
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <Badge>View only</Badge>
            )
          }
        />
        <CardBody className="grid gap-4">
          <BatchLinks subject={current} batches={batches} editable={editable} />
          {draft.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<Layers aria-hidden />}
              title="No chapters yet"
              description={
                aiOn
                  ? 'Let AI draft an outline from the subject, import your syllabus, or add your own.'
                  : 'Add your first chapter below.'
              }
            />
          ) : (
            <ol className="grid gap-3">
              {draft.map((c, ci) => (
                <li
                  key={c.key}
                  className="rounded-md border border-line bg-surface p-3"
                  onDragOver={(e) => editable && e.preventDefault()}
                  onDrop={(e) => editable && onDrop(e, ci, null)}
                >
                  <div className="flex items-center gap-2">
                    {editable && (
                      <span
                        draggable
                        onDragStart={() => setDrag({ chapter: ci, topic: null })}
                        className="cursor-grab text-ink-3"
                        aria-hidden
                        title="Drag to reorder"
                      >
                        <GripVertical className="size-4" />
                      </span>
                    )}
                    <span className="w-6 shrink-0 font-display text-h4 text-ink-3 tabular">{ci + 1}</span>
                    <Input
                      data-key={c.key}
                      aria-label={`Chapter ${ci + 1} name`}
                      value={c.name}
                      readOnly={!editable}
                      onChange={(e) => updateChapter(ci, (x) => ({ ...x, name: e.target.value }))}
                      placeholder="Chapter name"
                      className="font-semibold"
                    />
                    {c.fresh && <Badge tone="accent">New</Badge>}
                    {editable && (
                      <RowTools
                        label={`chapter ${c.name || ci + 1}`}
                        first={ci === 0}
                        last={ci === draft.length - 1}
                        onUp={() => setDraft((d) => move(d, ci, ci - 1))}
                        onDown={() => setDraft((d) => move(d, ci, ci + 1))}
                        onRemove={() => setDraft((d) => d.filter((_, i) => i !== ci))}
                      />
                    )}
                  </div>
                  <ul className="mt-2 grid gap-1.5 pl-8 max-sm:pl-2">
                    {c.topics.map((t, ti) => (
                      <li
                        key={t.key}
                        className="flex items-center gap-2"
                        onDragOver={(e) => editable && e.preventDefault()}
                        onDrop={(e) => {
                          e.stopPropagation();
                          if (editable) onDrop(e, ci, ti);
                        }}
                      >
                        {editable && (
                          <span
                            draggable
                            onDragStart={() => setDrag({ chapter: ci, topic: ti })}
                            className="cursor-grab text-ink-3"
                            aria-hidden
                            title="Drag to reorder"
                          >
                            <GripVertical className="size-4" />
                          </span>
                        )}
                        <Input
                          size="sm"
                          data-key={t.key}
                          aria-label={`Topic ${ti + 1} of ${c.name || `chapter ${ci + 1}`}`}
                          value={t.name}
                          readOnly={!editable}
                          placeholder="Topic"
                          onChange={(e) =>
                            updateChapter(ci, (x) => ({
                              ...x,
                              topics: x.topics.map((y, j) => (j === ti ? { ...y, name: e.target.value } : y)),
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editable) {
                              e.preventDefault();
                              const key = k();
                              updateChapter(ci, (x) => ({
                                ...x,
                                topics: [
                                  ...x.topics.slice(0, ti + 1),
                                  { key, name: '' },
                                  ...x.topics.slice(ti + 1),
                                ],
                              }));
                              setFocusKey(key);
                            }
                          }}
                        />
                        {t.fresh && <Badge tone="success">New</Badge>}
                        {editable && (
                          <RowTools
                            label={`topic ${t.name || ti + 1}`}
                            first={ti === 0}
                            last={ti === c.topics.length - 1}
                            onUp={() =>
                              updateChapter(ci, (x) => ({ ...x, topics: move(x.topics, ti, ti - 1) }))
                            }
                            onDown={() =>
                              updateChapter(ci, (x) => ({ ...x, topics: move(x.topics, ti, ti + 1) }))
                            }
                            onRemove={() =>
                              updateChapter(ci, (x) => ({
                                ...x,
                                topics: x.topics.filter((_, j) => j !== ti),
                              }))
                            }
                          />
                        )}
                      </li>
                    ))}
                    {editable && (
                      <li>
                        <Button
                          size="sm"
                          variant="ghost"
                          iconLeft={<Plus aria-hidden />}
                          onClick={() => {
                            const key = k();
                            updateChapter(ci, (x) => ({ ...x, topics: [...x.topics, { key, name: '' }] }));
                            setFocusKey(key);
                          }}
                        >
                          Add topic
                        </Button>
                      </li>
                    )}
                  </ul>
                </li>
              ))}
            </ol>
          )}
          {editable && (
            <div>
              <Button
                iconLeft={<Plus aria-hidden />}
                onClick={() => {
                  const key = k();
                  setDraft((d) => [...d, { key, name: '', topics: [] }]);
                  setFocusKey(key);
                }}
              >
                Add chapter
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          {editable && dirty && (
            <div className="sticky bottom-[calc(12px+var(--mob-bottom))] z-(--z-sticky) flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-overlay p-3 shadow-md">
              <span className="text-small text-ink-2">
                Unsaved changes. Removed chapters and topics are archived, not deleted.
              </span>
              <div className="flex gap-2">
                <Button onClick={() => setDraft(toDraft(current))}>Discard</Button>
                <Button
                  variant="primary"
                  loading={saving}
                  iconLeft={<Check aria-hidden />}
                  onClick={() => void save()}
                >
                  Save outline
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
      <CoverageCard subject={current} batches={batches} />
      {dialogs}
      <SubjectDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        batches={batches}
        subject={current}
        onCreated={() => router.refresh()}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        tone="danger"
        title={`Archive ${current.name}?`}
        description="It disappears from pickers and this page. Classes and content keep their links, and nothing is deleted."
        confirmLabel={`Archive ${current.name}`}
        onConfirm={async () => {
          const r = await archiveSubjectAction({ subjectId: current.id, archived: true });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(`${current.name} archived`, {
            action: {
              label: 'Undo',
              onClick: () =>
                void archiveSubjectAction({ subjectId: current.id, archived: false }).then(() =>
                  router.refresh(),
                ),
            },
          });
          setCurrentId(subjects.find((s) => s.id !== current.id)?.id ?? null);
          router.refresh();
        }}
      />
    </>
  );
}

function RowTools({
  label,
  first,
  last,
  onUp,
  onDown,
  onRemove,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}) {
  return (
    <span className="flex shrink-0 items-center">
      <IconButton size="sm" label={`Move ${label} up`} icon={<ChevronUp />} disabled={first} onClick={onUp} />
      <IconButton
        size="sm"
        label={`Move ${label} down`}
        icon={<ChevronDown />}
        disabled={last}
        onClick={onDown}
      />
      <IconButton size="sm" label={`Remove ${label}`} icon={<X />} onClick={onRemove} />
    </span>
  );
}

function BatchLinks({
  subject,
  batches,
  editable,
}: {
  subject: SyllabusSubject;
  batches: { id: string; name: string }[];
  editable: boolean;
}) {
  const [ids, setIds] = useState(subject.batchIds);
  const linkedKey = `${subject.id}:${subject.batchIds.join(',')}`;
  const [seenKey, setSeenKey] = useState(linkedKey);
  if (seenKey !== linkedKey) {
    setSeenKey(linkedKey);
    setIds(subject.batchIds);
  }
  async function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(next);
    const r = await linkBatchesAction({ subjectId: subject.id, batchIds: next }).catch(() => null);
    if (!r || !r.ok) {
      setIds(ids);
      toast.error(r && !r.ok ? r.error.message : "Couldn't save. Try again.");
    }
  }
  if (batches.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-small font-semibold text-ink-2">Studied by</span>
      {(editable ? batches : batches.filter((b) => ids.includes(b.id))).map((b) => (
        <Chip
          key={b.id}
          icon={ids.includes(b.id) ? <Check aria-hidden /> : <Users aria-hidden />}
          selected={ids.includes(b.id)}
          onClick={editable ? () => void toggle(b.id) : undefined}
        >
          {b.name}
        </Chip>
      ))}
    </div>
  );
}

interface SubjectDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  batches: { id: string; name: string }[];
  subject?: SyllabusSubject;
  onCreated: (id: string) => void;
}

function SubjectDialog(props: SubjectDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent size="sm">{props.open && <SubjectForm {...props} />}</DialogContent>
    </Dialog>
  );
}

function SubjectForm({ onOpenChange, batches, subject, onCreated }: SubjectDialogProps) {
  const [name, setName] = useState(subject?.name ?? '');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  async function submit() {
    setPending(true);
    const r = subject
      ? await updateSubjectAction({ subjectId: subject.id, name }).catch(() => null)
      : await createSubjectAction({ name, batchIds }).catch(() => null);
    setPending(false);
    if (!r) return setError("Couldn't reach Debrief. Try again.");
    if (!r.ok) return setError(r.error.fieldErrors?.name?.[0] ?? r.error.message);
    toast.success(subject ? 'Subject renamed' : `${name} added`);
    onOpenChange(false);
    onCreated(r.data.subjectId);
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{subject ? 'Rename subject' : 'New subject'}</DialogTitle>
      </DialogHeader>
      <DialogBody className="grid gap-4">
        <Field label="Subject name" required error={error}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Organic Chemistry"
            maxLength={160}
          />
        </Field>
        {!subject && batches.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-small font-semibold text-ink">Studied by</legend>
            <div className="flex flex-wrap gap-1.5">
              {batches.map((b) => (
                <Chip
                  key={b.id}
                  selected={batchIds.includes(b.id)}
                  onClick={() =>
                    setBatchIds(
                      batchIds.includes(b.id) ? batchIds.filter((x) => x !== b.id) : [...batchIds, b.id],
                    )
                  }
                >
                  {b.name}
                </Chip>
              ))}
            </div>
          </fieldset>
        )}
      </DialogBody>
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="primary" loading={pending} onClick={() => void submit()}>
          {subject ? 'Save name' : 'Add subject'}
        </Button>
      </DialogFooter>
    </>
  );
}

const STATE_LABEL = { taught: 'Taught', planned: 'Planned', not_yet: 'Not yet' } as const;

function CoverageCard({
  subject,
  batches,
}: {
  subject: SyllabusSubject;
  batches: { id: string; name: string }[];
}) {
  const linked = batches.filter((b) => subject.batchIds.includes(b.id));
  const [chosen, setBatchId] = useState(linked[0]?.id ?? null);
  const batchId = linked.some((b) => b.id === chosen) ? chosen : (linked[0]?.id ?? null);
  const [data, setData] = useState<BatchCoverage | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const failed = failedFor === batchId;
  useEffect(() => {
    if (!batchId) return;
    let live = true;
    void batchCoverageAction({ batchId })
      .catch(() => null)
      .then((r) => {
        if (!live) return;
        if (r?.ok) setData(r.data);
        else setFailedFor(batchId);
      });
    return () => {
      live = false;
    };
  }, [batchId, subject.id]);
  if (linked.length === 0) return null;
  const s = data?.batchId === batchId ? data.subjects.find((x) => x.id === subject.id) : undefined;
  return (
    <Card>
      <CardHeader
        title="Syllabus covered"
        info="Each topic counts as taught once a class of this batch that planned it has happened; planned when an upcoming class has it."
        actions={
          linked.length > 1 ? (
            <Select
              aria-label="Batch"
              value={batchId ?? undefined}
              onValueChange={setBatchId}
              options={linked.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : (
            <Badge>{linked[0]?.name}</Badge>
          )
        }
      />
      <CardBody className="grid gap-3">
        {failed && (
          <p className="text-small text-danger">Couldn&apos;t load coverage. Reload to try again.</p>
        )}
        {!s && !failed && <p className="text-small text-ink-3">Loading…</p>}
        {s && (
          <>
            <p className="text-small text-ink-2">
              <b className="text-ink">
                {s.taught} of {s.total}
              </b>{' '}
              topics taught
            </p>
            {s.chapters.map((c) => (
              <div key={c.id} className="grid gap-1.5">
                <span className="text-small font-semibold text-ink">{c.name}</span>
                <div className="flex flex-wrap gap-1.5">
                  {c.topics.map((t) => (
                    <Badge
                      key={t.id}
                      tone={t.state === 'taught' ? 'success' : t.state === 'planned' ? 'info' : 'neutral'}
                      variant={t.state === 'not_yet' ? 'outline' : 'soft'}
                    >
                      {t.name} · {STATE_LABEL[t.state]}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </CardBody>
    </Card>
  );
}
