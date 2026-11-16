'use client';

import {
  BookOpen,
  ChevronRight,
  Copy,
  FileText,
  Layers,
  LayoutGrid,
  List as ListIcon,
  Pencil,
  Play,
  Send,
  Tag,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DifficultyBadge,
  EmptyState,
  InfoTip,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  Select,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { deleteItemsAction, duplicateItemAction } from '../actions';
import { CONTENT_SOURCE_LABELS, CONTENT_TYPE_META, LIBRARY_STATUS, visibleTypes } from '../lib/content-types';
import {
  ALL,
  DEFAULT_LIBRARY_QUERY,
  LIBRARY_SORT_LABELS,
  LIBRARY_SORTS,
  compareLibraryRows,
  libraryQueryString,
  type LibraryQuery,
  type LibrarySort,
} from '../lib/library-query';
import { ContentTypeBadge } from './content-type-badge';
import { CreateMenu } from './create-menu';
import { MoveDialog } from './move-dialog';
import { ShareDialog } from './share-dialog';
import {
  editHref,
  formatShortDate,
  itemHref,
  timeAgo,
  type BatchDTO,
  type ClassDTO,
  type CreateContext,
  type LibraryAssignmentDTO,
  type LibraryFlags,
  type LibraryItemDTO,
  type LibraryRowDTO,
  type SyllabusDTO,
} from './types';

type Node = string; // 'all' | 'none' | 'sj:<id>' | 'ch:<id>' | 'tp:<id>'

function inNode(r: LibraryRowDTO, node: Node): boolean {
  if (node === ALL) return true;
  if (node === 'none') return !r.subjectId && !r.chapterId && r.topicIds.length === 0;
  const [k, id] = node.split(':');
  if (k === 'sj') return r.subjectId === id;
  if (k === 'ch') return r.chapterId === id;
  return !!id && r.topicIds.includes(id);
}

function nodeContext(node: Node): CreateContext {
  const [k, id] = node.split(':');
  if (k === 'sj') return { subjectId: id };
  if (k === 'ch') return { chapterId: id };
  if (k === 'tp') return { topicId: id };
  return {};
}

function StatusPill({ status }: { status: LibraryItemDTO['status'] }) {
  const s = LIBRARY_STATUS[status];
  return (
    <Badge tone={s.tone} title={s.tip}>
      {s.label}
    </Badge>
  );
}

const isAssignment = (r: LibraryRowDTO): r is LibraryAssignmentDTO => r.type === 'assignment';
const typeLabel = (r: LibraryRowDTO) => (isAssignment(r) ? 'Assignment' : CONTENT_TYPE_META[r.type].label);
const rowHref = (r: LibraryRowDTO) => (isAssignment(r) ? `/teach/assignments/${r.id}` : itemHref(r));
const rowEditHref = (r: LibraryRowDTO) => (isAssignment(r) ? `/teach/assignments/${r.id}/edit` : editHref(r));

/** Type chip for a row: the content type, or "Assignment". */
function RowTypeBadge({ r }: { r: LibraryRowDTO }) {
  if (!isAssignment(r)) return <ContentTypeBadge type={r.type} />;
  return (
    <Badge tone="warning" icon={<FileText aria-hidden className="size-3.5" />}>
      Assignment
    </Badge>
  );
}

/** Status chip for a row; a closed assignment says so. */
function RowStatus({ r }: { r: LibraryRowDTO }) {
  if (isAssignment(r) && r.closed)
    return (
      <Badge tone="neutral" title="Closed: students can’t hand in any more.">
        Closed
      </Badge>
    );
  return <StatusPill status={r.status} />;
}

function GenBadge({ g }: { g: LibraryItemDTO['generating'] }) {
  if (!g) return null;
  if (g === 'skipped')
    return (
      <Badge tone="warning" title="AI-made content was turned off before the AI started on this draft.">
        Not written
      </Badge>
    );
  return g === 'failed' ? (
    <Badge tone="danger">AI failed</Badge>
  ) : (
    <Badge tone="info" dot="pulse">
      AI writing…
    </Badge>
  );
}

export interface LibraryBrowserProps {
  items: LibraryItemDTO[];
  /** The teacher's assignments, listed next to content (only passed when `assignments` is on). */
  assignments?: LibraryAssignmentDTO[];
  /** The teacher's time zone, for due dates. */
  timeZone?: string;
  syllabus: SyllabusDTO;
  classes: ClassDTO[];
  batches: BatchDTO[];
  flags: LibraryFlags;
  /** Filters, sort and view parsed from the URL (`parseLibraryQuery`); changes are written back to the URL. */
  initialQuery?: LibraryQuery;
}

/**
 * The content library (prototype 70-library): syllabus tree, search, filters, sort, grid/list, bulk actions and a
 * detail panel showing where each item is used.
 */
export function LibraryBrowser({
  items: contentItems,
  assignments = [],
  timeZone,
  syllabus,
  classes,
  batches,
  flags,
  initialQuery = DEFAULT_LIBRARY_QUERY,
}: LibraryBrowserProps) {
  const router = useRouter();
  const items: LibraryRowDTO[] = useMemo(
    () => [...contentItems, ...assignments],
    [contentItems, assignments],
  );
  const [query, setQuery] = useState<LibraryQuery>(initialQuery);
  const { node, q, type, batch, cls, status, diff, source, sort, view } = query;
  /** Updates the view and mirrors it in the URL (no server round trip; reloads and links keep the filters). */
  const update = (patch: Partial<LibraryQuery>) => {
    const next = { ...query, ...patch };
    setQuery(next);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${libraryQueryString(next)}`,
    );
  };
  const setNode = (v: Node) => update({ node: v });
  const setQ = (v: string) => update({ q: v });
  const setType = (v: string) => update({ type: v });
  const setBatch = (v: string) => update({ batch: v });
  const setCls = (v: string) => update({ cls: v });
  const setStatus = (v: string) => update({ status: v });
  const setDiff = (v: string) => update({ diff: v });
  const setSource = (v: string) => update({ source: v });
  const setSort = (v: LibrarySort) => update({ sort: v });
  const setView = (v: 'grid' | 'list') => update({ view: v });
  const [selected, setSelected] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [shareIds, setShareIds] = useState<string[] | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);

  const del = useAction(deleteItemsAction, { onError: (e) => toast.error(e.message || 'Couldn’t delete') });
  const dup = useAction(duplicateItemAction, {
    onSuccess: (d) => {
      toast.success('Copy saved as a draft');
      router.push(`/teach/library/${d.id}`);
    },
    onError: (e) => toast.error(e.message || 'Couldn’t duplicate'),
  });

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = items.filter(
      (r) =>
        inNode(r, node) &&
        (type === ALL || r.type === type) &&
        (batch === ALL || r.batches.some((b) => b.id === batch)) &&
        (cls === ALL || (cls === 'none' ? !r.classId : r.classId === cls)) &&
        (status === ALL || r.status === status) &&
        (!flags.difficultyOn || diff === ALL || (diff === 'none' ? !r.difficulty : r.difficulty === diff)) &&
        (source === ALL || r.source === source) &&
        (!needle ||
          [r.title, typeLabel(r), r.classTitle ?? '', ...r.topicNames]
            .join(' ')
            .toLowerCase()
            .includes(needle)),
    );
    return out.sort(compareLibraryRows(sort));
  }, [items, node, q, type, batch, cls, status, diff, source, sort, flags.difficultyOn]);

  const filtersOn = !!q || [type, batch, cls, status, diff, source].some((v) => v !== ALL);
  const reset = () => update({ q: '', type: ALL, batch: ALL, cls: ALL, status: ALL, diff: ALL, source: ALL });
  const count = (n: Node) => items.filter((r) => inNode(r, n)).length;
  const nodeLabel = (() => {
    if (node === ALL) return '';
    if (node === 'none') return 'Not linked to the syllabus';
    const [k, id] = node.split(':');
    for (const s of syllabus.subjects) {
      if (k === 'sj' && s.id === id) return s.name;
      for (const c of s.chapters) {
        if (k === 'ch' && c.id === id) return `${s.name} › ${c.name}`;
        const t = c.topics.find((x) => x.id === id);
        if (k === 'tp' && t) return `${s.name} › ${c.name} › ${t.name}`;
      }
    }
    return '';
  })();
  const crumb = (r: LibraryRowDTO) => {
    const s = syllabus.subjects.find((x) => x.id === r.subjectId);
    const c = s?.chapters.find((x) => x.id === r.chapterId);
    return [s?.name, c?.name].filter(Boolean).join(' › ');
  };

  // Bulk actions (share, move, delete) are for content; assignments have their own pages.
  const visibleIds = filtered.filter((r) => !isAssignment(r)).map((r) => r.id);
  const allOn = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  const toggle = (id: string, on: boolean) =>
    setSelected((cur) => (on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)));
  const open = items.find((r) => r.id === openId) ?? null;
  const shareTitle = (ids: string[]) =>
    ids.length === 1 ? (items.find((r) => r.id === ids[0])?.title ?? 'item') : `${ids.length} items`;

  const treeButton = (n: Node, label: string, depth: number, extra?: ReactNode) => {
    const c = count(n);
    return (
      <button
        type="button"
        onClick={() => {
          setNode(n);
          setSelected([]);
        }}
        aria-current={node === n ? 'true' : undefined}
        className={[
          'flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-small transition-colors hover:bg-surface-2 focus-visible:focus-ring-inset max-md:min-h-10',
          node === n ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-2',
        ].join(' ')}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
      >
        {extra}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {c ? <span className="font-mono text-caption text-ink-3 tabular">{c}</span> : null}
      </button>
    );
  };

  const tree = (
    <nav aria-label="Syllabus" className="grid gap-0.5">
      <span className="eyebrow px-2 pb-1">Browse</span>
      {treeButton(ALL, 'All content', 0, <Layers aria-hidden className="size-4 shrink-0" />)}
      {syllabus.subjects.map((s) => {
        const isOpen = expanded[s.id] !== false;
        return (
          <div key={s.id} className="grid gap-0.5">
            <div className="flex items-center">
              <button
                type="button"
                aria-label={isOpen ? `Collapse ${s.name}` : `Expand ${s.name}`}
                aria-expanded={isOpen}
                onClick={() => setExpanded((e) => ({ ...e, [s.id]: !isOpen }))}
                className="grid size-7 shrink-0 place-items-center rounded-xs text-ink-3 hover:bg-surface-2 focus-visible:focus-ring"
              >
                <ChevronRight
                  aria-hidden
                  className={`size-4 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                />
              </button>
              <div className="min-w-0 flex-1">{treeButton(`sj:${s.id}`, s.name, 0)}</div>
            </div>
            {isOpen
              ? s.chapters.map((c) => {
                  const here = node === `ch:${c.id}` || c.topics.some((t) => node === `tp:${t.id}`);
                  return (
                    <div key={c.id} className="grid gap-0.5">
                      {treeButton(`ch:${c.id}`, c.name, 2)}
                      {here
                        ? c.topics.map((t) => <div key={t.id}>{treeButton(`tp:${t.id}`, t.name, 3)}</div>)
                        : null}
                    </div>
                  );
                })
              : null}
          </div>
        );
      })}
      {count('none')
        ? treeButton('none', 'Not linked to the syllabus', 0, <Tag aria-hidden className="size-4 shrink-0" />)
        : null}
    </nav>
  );

  const nodeOptions = [
    { value: ALL, label: 'All content' },
    ...syllabus.subjects.flatMap((s) => [
      { value: `sj:${s.id}`, label: s.name },
      ...s.chapters.flatMap((c) => [
        { value: `ch:${c.id}`, label: `${s.name} › ${c.name}` },
        ...c.topics.map((t) => ({ value: `tp:${t.id}`, label: `${c.name} › ${t.name}` })),
      ]),
    ]),
    ...(count('none') ? [{ value: 'none', label: 'Not linked to the syllabus' }] : []),
  ];

  const typeOptions = [
    { value: ALL, label: 'All types' },
    ...visibleTypes(flags.quizzesOn).map((t) => ({
      value: t,
      label: t === 'file' ? 'Uploaded files' : CONTENT_TYPE_META[t].label,
    })),
    ...(flags.assignmentsOn ? [{ value: 'assignment', label: 'Assignments' }] : []),
  ];

  const due = (r: LibraryAssignmentDTO) =>
    r.dueAt ? `Due ${formatShortDate(r.dueAt, timeZone)}` : 'No deadline';
  const doneLine = (r: LibraryRowDTO) =>
    isAssignment(r) ? (
      <span>
        {r.toGrade ? <span className="font-semibold text-warning-ink">{r.toGrade} to grade · </span> : null}
        {r.done}/{r.audience} handed in
      </span>
    ) : (
      <span>
        {Math.round((r.done / r.audience) * 100)}% done
        {r.averagePercent !== null ? ` · average ${r.averagePercent}%` : ''}
      </span>
    );

  const statsLine = (r: LibraryRowDTO) =>
    r.audience ? (
      <span className="inline-flex items-center gap-1">
        <Users aria-hidden className="size-3.5" />
        {r.audience} student{r.audience === 1 ? '' : 's'}
        {r.batches.length ? ` · ${r.batches.map((b) => b.name).join(', ')}` : ''}
      </span>
    ) : (
      'Not shared yet'
    );

  const card = (r: LibraryRowDTO) => {
    const on = selected.includes(r.id);
    return (
      <li key={r.id}>
        <Card
          padding="none"
          className={`relative h-full transition-colors ${on ? 'border-accent ring-1 ring-accent' : ''}`}
        >
          {isAssignment(r) ? null : (
            <div className="absolute top-3 right-3 z-10">
              <Checkbox
                checked={on}
                onCheckedChange={(v) => toggle(r.id, v === true)}
                aria-label={`Select ${r.title}`}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => setOpenId(r.id)}
            className="grid h-full w-full min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2 rounded-md p-4 pr-11 text-left focus-visible:focus-ring-inset"
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <RowTypeBadge r={r} />
              {r.difficulty ? <DifficultyBadge level={r.difficulty} /> : null}
              <RowStatus r={r} />
              <GenBadge g={r.generating} />
              {r.phase === 'pre' ? <Badge tone="info">Pre-class</Badge> : null}
            </span>
            <span className="font-display text-h4 text-ink [overflow-wrap:anywhere]">{r.title}</span>
            <span className="text-caption text-ink-3">{crumb(r) || 'Not linked to the syllabus'}</span>
            {r.topicNames.length ? (
              <span className="flex flex-wrap gap-1">
                {r.topicNames.slice(0, 4).map((t) => (
                  <Badge
                    key={t}
                    tone="neutral"
                    variant="outline"
                    icon={<Tag aria-hidden className="size-3" />}
                  >
                    {t}
                  </Badge>
                ))}
              </span>
            ) : null}
            <span className="flex min-w-0 items-center gap-1 text-small text-ink-2">
              {r.classTitle ? (
                <>
                  <Video aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{r.classTitle}</span>
                </>
              ) : isAssignment(r) ? (
                <span className="text-ink-3">No class</span>
              ) : (
                <>
                  <BookOpen aria-hidden className="size-3.5 shrink-0" />
                  Library · not in a class yet
                </>
              )}
            </span>
            <span className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-small text-ink-2">
              <span>{statsLine(r)}</span>
              {r.audience ? doneLine(r) : null}
            </span>
            {r.audience ? (
              <ProgressBar
                label={`${r.title}: done`}
                hideLabel
                size="sm"
                value={r.done}
                max={r.audience}
                tone="success"
              />
            ) : null}
            <span className="text-caption text-ink-3">
              {isAssignment(r)
                ? `${due(r)} · ${r.marks} marks`
                : `${CONTENT_SOURCE_LABELS[r.source]} · ${timeAgo(r.createdAt)}`}
            </span>
          </button>
        </Card>
      </li>
    );
  };

  const results = (() => {
    if (items.length === 0) {
      return (
        <EmptyState
          icon={<BookOpen aria-hidden />}
          title="Your library is empty"
          description="Create study notes, flashcards, practice sets or quizzes, or upload what you already have. Everything you make shows up here."
          action={
            <CreateMenu context={nodeContext(node)} flags={flags} syllabus={syllabus} classes={classes} />
          }
        />
      );
    }
    if (filtered.length === 0) {
      return (
        <EmptyState
          size="compact"
          icon={<BookOpen aria-hidden />}
          title="Nothing matches"
          description="Try another topic or filter, or use Create to add something here."
          action={filtersOn ? <Button onClick={reset}>Clear filters</Button> : undefined}
        />
      );
    }
    if (view === 'list') {
      return (
        <TableContainer stickyFirstColumn>
          <Table className="min-w-[960px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <span className="sr-only">Select</span>
                </TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Type</TableHead>
                {flags.difficultyOn ? <TableHead>Difficulty</TableHead> : null}
                <TableHead>Syllabus</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Batches</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="inline-flex items-center gap-1">
                    Work done
                    <InfoTip label="About work done">
                      Students who finished it, took the quiz or handed the assignment in, out of everyone it
                      was given to.
                    </InfoTip>
                  </span>
                </TableHead>
                <TableHead>
                  <span className="inline-flex items-center gap-1">
                    Average score
                    <InfoTip label="About average score">
                      Quizzes: the average of each student’s best finished attempt. Assignments: the average
                      mark of graded work. As a percentage of the marks.
                    </InfoTip>
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r) => (
                <TableRow key={r.id} selected={selected.includes(r.id)}>
                  <TableCell>
                    {isAssignment(r) ? null : (
                      <Checkbox
                        checked={selected.includes(r.id)}
                        onCheckedChange={(v) => toggle(r.id, v === true)}
                        aria-label={`Select ${r.title}`}
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => setOpenId(r.id)}
                      className="text-left font-semibold text-ink hover:underline focus-visible:focus-ring"
                    >
                      {r.title}
                    </button>
                    <GenBadge g={r.generating} />
                  </TableCell>
                  <TableCell>
                    <RowTypeBadge r={r} />
                  </TableCell>
                  {flags.difficultyOn ? (
                    <TableCell>
                      {r.difficulty ? (
                        <DifficultyBadge level={r.difficulty} />
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell className="min-w-[180px] text-small">
                    {crumb(r) || <span className="text-ink-3">—</span>}
                    {r.topicNames.length ? (
                      <span className="block text-caption text-ink-3">
                        {r.topicNames.slice(0, 2).join(', ')}
                        {r.topicNames.length > 2 ? ` +${r.topicNames.length - 2}` : ''}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate text-small">
                    {r.classTitle ?? <span className="text-ink-3">—</span>}
                  </TableCell>
                  <TableCell className="text-small">
                    {r.batches.map((b) => b.name).join(', ') || <span className="text-ink-3">—</span>}
                  </TableCell>
                  <TableCell>
                    <RowStatus r={r} />
                  </TableCell>
                  <TableCell className="min-w-[120px] text-small">
                    {r.audience ? (
                      <span className="grid gap-1">
                        {r.done}/{r.audience}
                        <ProgressBar
                          label={`${r.title}: done`}
                          hideLabel
                          size="sm"
                          value={r.done}
                          max={r.audience}
                          tone="success"
                        />
                      </span>
                    ) : (
                      <span className="text-ink-3">Not shared</span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-small tabular">
                    {r.averagePercent === null ? (
                      <span className="text-ink-3">—</span>
                    ) : (
                      `${r.averagePercent}%`
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    }
    return (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
        {filtered.map(card)}
      </ul>
    );
  })();

  return (
    <div className="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="max-md:hidden">
        <Card
          padding="sm"
          className="sticky top-[calc(var(--topbar-h)+12px)] max-h-[calc(100dvh-var(--topbar-h)-24px)] overflow-y-auto"
        >
          {tree}
        </Card>
      </aside>
      <section className="grid min-w-0 content-start gap-4" aria-label="Library items">
        <div className="md:hidden">
          <Select
            value={node}
            onValueChange={(v) => setNode(v)}
            options={nodeOptions}
            aria-label="Browse by syllabus"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="col-span-2 lg:col-span-1">
            <SearchInput
              value={q}
              onValueChange={setQ}
              placeholder="Search titles, topics or classes"
              label="Search the library"
            />
          </div>
          <div className="contents">
            <Select size="sm" value={type} onValueChange={setType} options={typeOptions} aria-label="Type" />
            <Select
              size="sm"
              value={batch}
              onValueChange={setBatch}
              options={[
                { value: ALL, label: 'All batches' },
                ...batches.map((b) => ({ value: b.id, label: b.name })),
              ]}
              aria-label="Batch"
            />
            <Select
              size="sm"
              value={cls}
              onValueChange={setCls}
              options={[
                { value: ALL, label: 'All classes' },
                { value: 'none', label: 'Not in a class' },
                ...classes.map((c) => ({
                  value: c.id,
                  label: c.title.length > 34 ? `${c.title.slice(0, 33)}…` : c.title,
                })),
              ]}
              aria-label="Class"
            />
            <Select
              size="sm"
              value={status}
              onValueChange={setStatus}
              options={[
                { value: ALL, label: 'Any status' },
                { value: 'shared', label: 'Shared' },
                { value: 'notshared', label: 'Not shared' },
                { value: 'draft', label: 'Draft' },
              ]}
              aria-label="Status"
            />
            {flags.difficultyOn ? (
              <Select
                size="sm"
                value={diff}
                onValueChange={setDiff}
                options={[
                  { value: ALL, label: 'Any difficulty' },
                  { value: 'easy', label: 'Easy' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'hard', label: 'Hard' },
                  { value: 'none', label: 'No level set' },
                ]}
                aria-label="Difficulty"
              />
            ) : null}
            <Select
              size="sm"
              value={source}
              onValueChange={setSource}
              options={[
                { value: ALL, label: 'Any source' },
                { value: 'ai', label: 'Made by AI' },
                { value: 'upload', label: 'Uploaded' },
                { value: 'manual', label: 'Written by you' },
              ]}
              aria-label="Source"
            />
            <Select
              size="sm"
              value={sort}
              onValueChange={(v) => {
                const next = LIBRARY_SORTS.find((x) => x === v);
                if (next) setSort(next);
              }}
              options={LIBRARY_SORTS.filter((x) => x !== 'score' || flags.quizzesOn).map((x) => ({
                value: x,
                label: LIBRARY_SORT_LABELS[x],
              }))}
              aria-label="Sort"
            />
            <div className="flex items-center">
              <SegmentedControl<'grid' | 'list'>
                aria-label="View"
                size="sm"
                value={view}
                onValueChange={setView}
                options={[
                  {
                    value: 'grid',
                    label: <LayoutGrid aria-hidden className="size-4" />,
                    'aria-label': 'Grid view',
                  },
                  {
                    value: 'list',
                    label: <ListIcon aria-hidden className="size-4" />,
                    'aria-label': 'List view',
                  },
                ]}
              />
            </div>
          </div>
        </div>
        {nodeLabel ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent" icon={<BookOpen aria-hidden className="size-3.5" />}>
              {nodeLabel}
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => setNode(ALL)}>
              Show everything
            </Button>
            {node !== 'none' ? (
              <CreateMenu
                context={nodeContext(node)}
                flags={flags}
                syllabus={syllabus}
                classes={classes}
                label="Create here"
                size="sm"
              />
            ) : null}
          </div>
        ) : null}

        {selected.length ? (
          <div
            role="region"
            aria-label="Bulk actions"
            className="sticky top-2 z-(--z-sticky) flex flex-wrap items-center gap-2 rounded-md border border-accent bg-accent-soft p-2.5"
          >
            <span className="font-semibold text-accent-ink">{selected.length} selected</span>
            <span className="flex-1" />
            <Button
              size="sm"
              variant="primary"
              iconLeft={<Send aria-hidden />}
              onClick={() => setShareIds(selected)}
            >
              Share or assign
            </Button>
            <Button size="sm" iconLeft={<Tag aria-hidden />} onClick={() => setMoveIds(selected)}>
              Move to topic
            </Button>
            <Button
              size="sm"
              variant="danger-ghost"
              iconLeft={<Trash2 aria-hidden />}
              onClick={() => setDeleteIds(selected)}
            >
              Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              Clear selection
            </Button>
          </div>
        ) : null}

        {items.length ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Checkbox
              checked={
                allOn ? true : selected.some((id) => visibleIds.includes(id)) ? 'indeterminate' : false
              }
              onCheckedChange={(v) =>
                setSelected((cur) =>
                  v === true
                    ? [...new Set([...cur, ...visibleIds])]
                    : cur.filter((id) => !visibleIds.includes(id)),
                )
              }
              label={
                <span aria-live="polite">
                  {filtered.length} item{filtered.length === 1 ? '' : 's'}
                </span>
              }
            />
            {filtersOn ? (
              <Button size="sm" variant="ghost" onClick={reset}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : null}

        {results}
      </section>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        {open ? (
          <SheetContent side="right" size="md">
            <SheetHeader>
              <div className="flex flex-wrap gap-1.5">
                <RowTypeBadge r={open} />
                {open.difficulty ? <DifficultyBadge level={open.difficulty} /> : null}
                <RowStatus r={open} />
                <GenBadge g={open.generating} />
              </div>
              <SheetTitle>{open.title}</SheetTitle>
              <SheetDescription>{crumb(open) || 'Not linked to the syllabus'}</SheetDescription>
            </SheetHeader>
            <SheetBody className="grid content-start gap-5">
              {isAssignment(open) ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" asChild iconLeft={<FileText aria-hidden />}>
                    <Link href={rowHref(open)}>Open assignment</Link>
                  </Button>
                  <Button size="sm" asChild iconLeft={<Pencil aria-hidden />}>
                    <Link href={rowEditHref(open)}>Edit</Link>
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    iconLeft={<Send aria-hidden />}
                    onClick={() => setShareIds([open.id])}
                  >
                    Share or assign
                  </Button>
                  <Button size="sm" asChild>
                    <Link href={itemHref(open)}>{open.type === 'quiz' ? 'Open results' : 'Open'}</Link>
                  </Button>
                  <Button size="sm" asChild iconLeft={<Pencil aria-hidden />}>
                    <Link href={editHref(open)}>Edit</Link>
                  </Button>
                  {open.type === 'quiz' ? (
                    <Button size="sm" asChild iconLeft={<Play aria-hidden />}>
                      <Link href={`${editHref(open)}?preview=1`}>Preview as a student</Link>
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    iconLeft={<Copy aria-hidden />}
                    loading={dup.isPending}
                    onClick={() => void dup.execute({ itemId: open.id })}
                  >
                    Duplicate
                  </Button>
                  <Button size="sm" iconLeft={<Tag aria-hidden />} onClick={() => setMoveIds([open.id])}>
                    Move
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    iconLeft={<Trash2 aria-hidden />}
                    onClick={() => setDeleteIds([open.id])}
                  >
                    Delete
                  </Button>
                </div>
              )}
              <section className="grid gap-2">
                <span className="eyebrow">Where it’s used</span>
                <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 text-small">
                  <dt className="text-ink-3">Class</dt>
                  <dd className="text-ink">{open.classTitle ?? 'Not in a class'}</dd>
                  <dt className="text-ink-3">Topics</dt>
                  <dd className="flex flex-wrap gap-1">
                    {open.topicNames.length ? (
                      open.topicNames.map((t) => (
                        <Badge key={t} tone="neutral" variant="outline">
                          {t}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-ink-3">None</span>
                    )}
                  </dd>
                  <dt className="text-ink-3">Batches</dt>
                  <dd className="flex flex-wrap gap-1">
                    {open.batches.length ? (
                      open.batches.map((b) => (
                        <Badge key={b.id} tone="accent" icon={<Users aria-hidden className="size-3" />}>
                          {b.name}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-ink-3">None yet</span>
                    )}
                  </dd>
                  {!isAssignment(open) && open.count !== null && CONTENT_TYPE_META[open.type].unit ? (
                    <>
                      <dt className="text-ink-3">Size</dt>
                      <dd className="text-ink">
                        {open.count} {CONTENT_TYPE_META[open.type].unit}
                      </dd>
                    </>
                  ) : null}
                </dl>
              </section>
              <section className="grid gap-2">
                <span className="eyebrow">{isAssignment(open) ? 'Submissions' : 'Shared with'}</span>
                {isAssignment(open) ? (
                  open.audience ? (
                    <div className="grid gap-2 rounded-sm border border-line p-3 text-small">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-semibold text-ink">
                          {open.batches.map((b) => b.name).join(', ') ||
                            `${open.audience} student${open.audience === 1 ? '' : 's'}`}
                        </span>
                        <span className="text-ink-2">
                          {due(open)} · {open.marks} marks
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2 text-ink-2">
                        <span>
                          {open.done}/{open.audience} handed in
                          {open.toGrade ? ` · ${open.toGrade} to grade` : ''}
                        </span>
                        <span>
                          {open.averagePercent === null
                            ? 'Not graded yet'
                            : `Average ${open.averagePercent}%`}
                        </span>
                      </div>
                      <ProgressBar
                        label="Handed in"
                        hideLabel
                        value={open.done}
                        max={open.audience}
                        tone="success"
                      />
                    </div>
                  ) : (
                    <p className="text-small text-ink-3">
                      A draft. Students see it once you send it from the assignment page.
                    </p>
                  )
                ) : open.audience ? (
                  <div className="grid gap-2 rounded-sm border border-line p-3 text-small">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {open.audience} student{open.audience === 1 ? '' : 's'}
                      </span>
                      <span className="text-ink-2">
                        {open.opened} opened · {open.done} {open.type === 'quiz' ? 'took it' : 'done'}
                      </span>
                    </div>
                    {open.averagePercent !== null ? (
                      <span className="text-ink-2">Average score {open.averagePercent}%</span>
                    ) : null}
                    <ProgressBar
                      label="Done"
                      hideLabel
                      value={open.done}
                      max={open.audience}
                      tone="success"
                    />
                  </div>
                ) : (
                  <p className="text-small text-ink-3">
                    Not shared yet. Share it with a batch so students see it.
                  </p>
                )}
              </section>
              <p className="text-caption text-ink-3">
                {CONTENT_SOURCE_LABELS[open.source]} · {timeAgo(open.createdAt)}
              </p>
            </SheetBody>
            <SheetFooter>
              <Button asChild variant="primary">
                <Link href={rowHref(open)}>Open {typeLabel(open).toLowerCase()}</Link>
              </Button>
            </SheetFooter>
          </SheetContent>
        ) : null}
      </Sheet>

      {shareIds ? (
        <ShareDialog
          open
          onOpenChange={(o) => {
            if (!o) setShareIds(null);
          }}
          itemIds={shareIds}
          title={shareTitle(shareIds)}
          batches={batches}
          isQuiz={shareIds.every((id) => items.find((r) => r.id === id)?.type === 'quiz')}
        />
      ) : null}
      {moveIds ? (
        <MoveDialog
          open
          onOpenChange={(o) => {
            if (!o) setMoveIds(null);
          }}
          itemIds={moveIds}
          syllabus={syllabus}
          initial={
            moveIds.length === 1
              ? (() => {
                  const r = items.find((x) => x.id === moveIds[0]);
                  return r
                    ? { subjectId: r.subjectId, chapterId: r.chapterId, topicIds: r.topicIds }
                    : undefined;
                })()
              : undefined
          }
          onMoved={() => setSelected([])}
        />
      ) : null}
      <ConfirmDialog
        open={!!deleteIds}
        onOpenChange={(o) => !o && setDeleteIds(null)}
        tone="danger"
        title={
          deleteIds?.length === 1
            ? `Delete “${shareTitle(deleteIds)}”?`
            : `Delete ${deleteIds?.length ?? 0} items?`
        }
        description="Students lose access straight away. Marks already given stay in the gradebook."
        confirmLabel={deleteIds?.length === 1 ? 'Delete item' : `Delete ${deleteIds?.length ?? 0} items`}
        onConfirm={async () => {
          if (!deleteIds) return;
          const r = await del.execute({ itemIds: deleteIds });
          if (!r.ok) throw new Error(r.error.message);
          toast.success(r.data.deleted === 1 ? 'Deleted' : `${r.data.deleted} items deleted`);
          setSelected((cur) => cur.filter((id) => !deleteIds.includes(id)));
          setOpenId(null);
          setDeleteIds(null);
          router.refresh();
        }}
      />
    </div>
  );
}
