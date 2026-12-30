'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDownUp,
  CalendarCheck,
  CalendarOff,
  ChevronDown,
  ChevronUp,
  Copy,
  Layers,
  Mail,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Checkbox,
  Chip,
  Combobox,
  ConfirmDialog,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  InfoTip,
  Input,
  PageHeader,
  Select,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
  TimePicker,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SubjectChapterPicker, TopicPicker, type PickerSubject } from '@/features/syllabus/client';
import { aiHelpersOn } from '@/lib/features/catalog';
import { useFeatures } from '@/lib/features/client';
import {
  addHolidayAction,
  archivePlanAction,
  checkPlanRowsAction,
  fillFromChapterAction,
  removeHolidayAction,
  savePlanAction,
  schedulePlanAction,
} from '../actions';
import { meetingLinkProblem, platformOption, PLATFORM_OPTIONS } from '../lib/platform';
import type { Holiday, PlanMaterial, PlanPlatform, PlanRow, PlanSummary, RowCheck } from '../types';
import { RowMaterial } from './row-material';

const DURATIONS = [30, 45, 60, 75, 90, 120];
const WEEKDAYS: [number, string][] = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
];
const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const weekdayName = (k: string) => dateOf(k).toLocaleDateString('en-IN', { weekday: 'long' });
const shortDate = (k: string) =>
  dateOf(k).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
let seq = 0;
const newKey = () => `row_${Date.now().toString(36)}${(seq++).toString(36)}`;
function endTime(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + minutes;
  const hh = Math.floor(total / 60) % 24;
  const d = new Date(2000, 0, 1, hh, total % 60);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export interface PlannerData {
  plans: PlanSummary[];
  plan: {
    id: string;
    name: string;
    meetingPlatform: PlanPlatform;
    meetingUrl: string | null;
    rows: PlanRow[];
    materials: Record<string, PlanMaterial>;
  } | null;
  /** Library items rows can carry as pre-class material; null when `content_library` is off (no attach UI). */
  materials: PlanMaterial[] | null;
  orgId: string;
  checks: RowCheck[];
  batches: { id: string; name: string; studentIds: string[] }[];
  students: { id: string; name: string }[];
  subjects: PickerSubject[];
  batchSubjects: Record<string, string[]>;
  holidays: Holiday[];
  timeZone: string;
  today: string;
}

/** Plan classes: lay out a batch's classes in one table, check clashes, then schedule them all at once. */
export function PlannerEditor({ data }: { data: PlannerData }) {
  const router = useRouter();
  const [planId, setPlanId] = useState(data.plan?.id ?? null);
  const [name, setName] = useState(data.plan?.name ?? '');
  const [meetingUrl, setMeetingUrl] = useState(data.plan?.meetingUrl ?? '');
  const [platform, setPlatform] = useState<PlanPlatform>(data.plan?.meetingPlatform ?? 'google_meet');
  // Links typed per platform, so switching back and forth keeps each one.
  const [links, setLinks] = useState<Partial<Record<PlanPlatform, string>>>({});
  const [materialInfo, setMaterialInfo] = useState<Record<string, PlanMaterial>>(() => ({
    ...Object.fromEntries((data.materials ?? []).map((m) => [m.id, m])),
    ...(data.plan?.materials ?? {}),
  }));
  const linkError = meetingLinkProblem(platform, meetingUrl) ?? undefined;
  const [rows, setRows] = useState<PlanRow[]>(data.plan?.rows ?? []);
  const [checks, setChecks] = useState<Map<string, RowCheck>>(new Map(data.checks.map((c) => [c.key, c])));
  const [selected, setSelected] = useState<string[]>([]);
  const [savedAt, setSavedAt] = useState<Date | null>(data.plan ? new Date() : null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>();
  const [fillOpen, setFillOpen] = useState(false);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [editing, setEditing] = useState(Boolean(data.plan));
  const serverSignature = JSON.stringify(data.plan);
  const [seenSignature, setSeenSignature] = useState(serverSignature);
  // Reset when the server sends a different plan (another plan picked, or rows changed by scheduling).
  if (seenSignature !== serverSignature) {
    setSeenSignature(serverSignature);
    setPlanId(data.plan?.id ?? null);
    setName(data.plan?.name ?? '');
    setMeetingUrl(data.plan?.meetingUrl ?? '');
    setPlatform(data.plan?.meetingPlatform ?? 'google_meet');
    setLinks({});
    setMaterialInfo((cur) => ({ ...cur, ...(data.plan?.materials ?? {}) }));
    setRows(data.plan?.rows ?? []);
    setChecks(new Map(data.checks.map((c) => [c.key, c])));
    setEditing(Boolean(data.plan));
    setDirty(false);
  }

  const update = (next: PlanRow[]) => {
    setRows(next);
    setDirty(true);
  };
  const patch = (key: string, p: Partial<PlanRow>) =>
    update(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));

  // Re-check rows after edits (debounced).
  useEffect(() => {
    if (!editing) return;
    const h = setTimeout(async () => {
      const r = await checkPlanRowsAction({ rows }).catch(() => null);
      if (r?.ok) setChecks(new Map(r.data.map((c) => [c.key, c])));
    }, 500);
    return () => clearTimeout(h);
  }, [rows, editing]);

  const save = useCallback(
    async (quiet = false) => {
      if (!name.trim()) {
        setNameError('Name the plan.');
        if (!quiet) toast.error('Name the plan before saving it.');
        return null;
      }
      if (meetingLinkProblem(platform, meetingUrl)) {
        if (!quiet) toast.error('Fix the meeting link before saving.');
        return null;
      }
      setSaving(true);
      const r = await savePlanAction({
        planId: planId ?? undefined,
        name,
        meetingPlatform: platform,
        meetingUrl,
        rows,
      }).catch(() => null);
      setSaving(false);
      if (!r) {
        if (!quiet) toast.error("Couldn't reach Debrief. Your plan is still here; try again.");
        return null;
      }
      if (!r.ok) {
        if (!quiet)
          toast.error(
            r.error.fieldErrors
              ? (Object.values(r.error.fieldErrors)[0]?.[0] ?? r.error.message)
              : r.error.message,
          );
        return null;
      }
      // Keep client keys; take server ids by position.
      const withIds = rows.map((row, i) => ({ ...row, id: r.data.rows[i]?.id ?? row.id }));
      setRows(withIds);
      setPlanId(r.data.id);
      setSavedAt(new Date());
      setDirty(false);
      if (!planId) router.replace(`/teach/planner?plan=${r.data.id}`, { scroll: false });
      if (!quiet) toast.success('Draft saved');
      return { ...r.data, rows: withIds };
    },
    [name, platform, meetingUrl, rows, planId, router],
  );

  // Autosave drafts of saved plans.
  useEffect(() => {
    if (!planId || !dirty) return;
    const h = setTimeout(() => void save(true), 2000);
    return () => clearTimeout(h);
  }, [planId, dirty, save]);

  const pendingRows = rows.filter((r) => !r.classId);
  const ready = pendingRows.filter((r) => checks.get(r.key)?.ready);
  const blocked = pendingRows.length - ready.length;
  const target = selected.length ? ready.filter((r) => selected.includes(r.key)) : ready;
  const batchName = useMemo(() => new Map(data.batches.map((b) => [b.id, b.name])), [data.batches]);
  const dates = rows.flatMap((r) => (r.date ? [r.date] : [])).sort();
  const usedBatches = [...new Set(rows.flatMap((r) => r.batchIds))]
    .map((id) => batchName.get(id))
    .filter(Boolean);

  async function scheduleNow() {
    const saved = dirty || !planId ? await save(true) : { id: planId, rows };
    if (!saved) throw new Error('Save the plan first (check its name).');
    const ids = (selected.length ? saved.rows.filter((r) => selected.includes(r.key)) : saved.rows).flatMap(
      (r) => (r.id && !r.classId ? [r.id] : []),
    );
    const r = await schedulePlanAction({ planId: saved.id, rowIds: ids });
    if (!r.ok)
      throw new Error(
        r.error.fieldErrors
          ? (Object.values(r.error.fieldErrors)[0]?.[0] ?? r.error.message)
          : r.error.message,
      );
    const byId = new Map(r.data.plan.rows.map((x) => [x.id, x]));
    setRows((cur) =>
      cur.map((row) =>
        row.id && byId.get(row.id)?.classId ? { ...row, classId: byId.get(row.id)?.classId ?? null } : row,
      ),
    );
    setSelected([]);
    if (r.data.skipped.length)
      toast.warning(
        `${r.data.scheduled} classes scheduled. ${r.data.skipped.length} skipped: ${r.data.skipped[0]?.reason ?? ''}`,
      );
    else toast.success(`${r.data.scheduled} classes scheduled. Invites are on their way.`);
    router.refresh();
  }

  function newPlan() {
    setPlanId(null);
    setName('');
    setMeetingUrl('');
    setPlatform('google_meet');
    setLinks({});
    setRows([]);
    setChecks(new Map());
    setEditing(true);
    setDirty(false);
    setFillOpen(true);
    // Only the address: a page load that arrives late on a slow connection would wipe what was added meanwhile.
    window.history.replaceState(null, '', '/teach/planner?new=1');
  }

  return (
    <>
      <PageHeader
        title="Plan classes"
        description="Lay out a batch's classes for the coming weeks in one table, then schedule them all at once. Nothing reaches students until you schedule."
        actions={
          <>
            <Button iconLeft={<CalendarOff aria-hidden />} onClick={() => setHolidaysOpen(true)}>
              Days off{data.holidays.length ? ` (${data.holidays.length})` : ''}
            </Button>
            <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={newPlan}>
              New plan
            </Button>
          </>
        }
      />
      {data.plans.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="list" aria-label="Your plans">
          {data.plans.map((p) => (
            <span role="listitem" key={p.id}>
              <Chip
                selected={p.id === planId}
                icon={<Layers aria-hidden />}
                onClick={() => {
                  // The page still holds this plan (left with "New plan"): show it again.
                  if (p.id === data.plan?.id) setSeenSignature('');
                  router.push(`/teach/planner?plan=${p.id}`);
                }}
              >
                {p.name} · {p.rows} classes{p.scheduled ? ` (${p.scheduled} scheduled)` : ''}
              </Chip>
            </span>
          ))}
        </div>
      )}
      {!editing ? (
        <Card>
          <EmptyState
            icon={<Layers aria-hidden />}
            title={data.plans.length ? 'Pick a plan above, or start a new one' : 'No plans yet'}
            description="Fill a plan from a chapter: pick the batch, the days and the time, and one class per topic appears, spread over the weeks."
            action={
              <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={newPlan}>
                New plan
              </Button>
            }
          />
        </Card>
      ) : (
        <Card>
          <CardBody className="grid gap-4">
            <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,11rem)_minmax(0,1.3fr)] items-start gap-3 max-lg:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] max-sm:grid-cols-1">
              <Field label="Plan name" required error={nameError} className="max-lg:col-span-full">
                <Input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameError(undefined);
                    setDirty(true);
                  }}
                  placeholder="e.g. DSA Batch 7 · Dynamic Programming"
                  maxLength={120}
                />
              </Field>
              <div className="contents">
                <Field label="Video platform">
                  <Select
                    aria-label="Video platform"
                    value={platform}
                    onValueChange={(v) => {
                      const next = PLATFORM_OPTIONS.find((o) => o.value === v)?.value ?? 'other';
                      setLinks((cur) => ({ ...cur, [platform]: meetingUrl }));
                      setPlatform(next);
                      setMeetingUrl(links[next] ?? (next === 'other' ? meetingUrl : ''));
                      setDirty(true);
                    }}
                    options={PLATFORM_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                  />
                </Field>
                <Field
                  label={platform === 'other' ? 'Meeting link' : `${platformOption(platform).label} link`}
                  optional
                  error={linkError}
                  info={
                    platform === 'other'
                      ? 'Any https link students open to join.'
                      : `Used for every class scheduled from this plan. Paste your ${platformOption(platform).label} meeting link; you can change it per class later.`
                  }
                >
                  <Input
                    value={meetingUrl}
                    onChange={(e) => {
                      setMeetingUrl(e.target.value);
                      setDirty(true);
                    }}
                    placeholder={platformOption(platform).placeholder}
                    inputMode="url"
                  />
                </Field>
              </div>
              <div className="col-span-full flex flex-wrap gap-2">
                <Button iconLeft={<Layers aria-hidden />} onClick={() => setFillOpen(true)}>
                  Fill from chapter
                </Button>
                <Button
                  iconLeft={<Plus aria-hidden />}
                  onClick={() => {
                    const last = rows[rows.length - 1];
                    update([
                      ...rows,
                      {
                        key: newKey(),
                        title: '',
                        subjectId: last?.subjectId ?? null,
                        chapterId: last?.chapterId ?? null,
                        topicId: null,
                        date: last?.date ?? data.today,
                        time: last?.time ?? '18:00',
                        durationMin: last?.durationMin ?? 60,
                        batchIds: last?.batchIds ?? [],
                        studentIds: [],
                        note: null,
                        classId: null,
                      },
                    ]);
                  }}
                >
                  Add class
                </Button>
                <Button iconLeft={<Save aria-hidden />} loading={saving} onClick={() => void save()}>
                  Save draft
                </Button>
                {planId && (
                  <IconButton label="Archive plan" icon={<Trash2 />} onClick={() => setArchiveOpen(true)} />
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-2 text-small text-ink-2">
              <span>
                {rows.length} classes{usedBatches.length ? ` · ${usedBatches.join(', ')}` : ''}
                {dates.length
                  ? ` · ${shortDate(dates[0] ?? '')} – ${shortDate(dates[dates.length - 1] ?? '')}`
                  : ''}
              </span>
              <span className="flex items-center gap-2">
                {ready.length > 0 && <Badge tone="success">{ready.length} ready</Badge>}
                {blocked > 0 && <Badge tone="warning">{blocked} need attention</Badge>}
                <span className="text-ink-3">
                  {saving ? 'Saving…' : dirty ? 'Unsaved changes' : savedAt ? 'Draft saved' : 'Not saved yet'}
                </span>
                <InfoTip label="About drafts">
                  Saved plans save themselves as you edit. Drafted rows never appear to students until you
                  schedule them.
                </InfoTip>
              </span>
            </div>
            {rows.length === 0 ? (
              <EmptyState
                size="compact"
                icon={<Layers aria-hidden />}
                title="This plan is empty"
                description="Use “Fill from chapter” to add one class per topic, or add classes one by one."
              />
            ) : (
              <ol className="grid gap-3">
                {rows.map((r, i) => (
                  <PlanRowEditor
                    key={r.key}
                    index={i}
                    row={r}
                    count={rows.length}
                    check={checks.get(r.key)}
                    data={data}
                    selected={selected.includes(r.key)}
                    materialInfo={materialInfo}
                    onMaterialAdded={(m) => setMaterialInfo((cur) => ({ ...cur, [m.id]: m }))}
                    onSelect={(on) =>
                      setSelected(on ? [...selected, r.key] : selected.filter((x) => x !== r.key))
                    }
                    onChange={(p) => patch(r.key, p)}
                    onMove={(by) => {
                      const next = [...rows];
                      const [item] = next.splice(i, 1);
                      if (item) next.splice(Math.max(0, Math.min(next.length, i + by)), 0, item);
                      update(next);
                    }}
                    onDuplicate={() => {
                      const d = r.date ? dateOf(r.date) : null;
                      if (d) d.setDate(d.getDate() + 7);
                      const copy = {
                        ...r,
                        key: newKey(),
                        id: undefined,
                        classId: null,
                        date: d ? keyOf(d) : r.date,
                      };
                      update([...rows.slice(0, i + 1), copy, ...rows.slice(i + 1)]);
                    }}
                    onRemove={() => update(rows.filter((x) => x.key !== r.key))}
                  />
                ))}
              </ol>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-small text-ink-3">
                <Mail aria-hidden className="size-4 shrink-0" />
                {meetingUrl && !linkError
                  ? `Scheduling creates each class with your ${platform === 'other' ? 'meeting' : platformOption(platform).label} link and sends calendar invites to every student.`
                  : 'Scheduling creates each class and sends calendar invites to every student.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  iconLeft={<ArrowDownUp aria-hidden />}
                  onClick={() =>
                    update(
                      [...rows].sort((a, b) =>
                        `${a.date ?? '9'}${a.time ?? ''}`.localeCompare(`${b.date ?? '9'}${b.time ?? ''}`),
                      ),
                    )
                  }
                >
                  Sort by date
                </Button>
                <Button
                  variant="primary"
                  iconLeft={<CalendarCheck aria-hidden />}
                  disabled={target.length === 0}
                  onClick={() => setConfirmOpen(true)}
                >
                  {selected.length
                    ? `Schedule selected (${target.length})`
                    : `Schedule all (${target.length})`}
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      )}
      <FillDialog
        open={fillOpen}
        onOpenChange={setFillOpen}
        data={data}
        existing={rows}
        onFilled={(newRows, newChecks, suggestedName) => {
          update([...rows, ...newRows]);
          setChecks(new Map(newChecks.map((c) => [c.key, c])));
          if (!name.trim()) setName(suggestedName);
          setEditing(true);
        }}
      />
      <HolidaysSheet open={holidaysOpen} onOpenChange={setHolidaysOpen} holidays={data.holidays} />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Schedule ${target.length} class${target.length === 1 ? '' : 'es'}?`}
        description={`Each class is created${meetingUrl ? ` with the ${platformOption(platform).label === 'Other link' ? 'meeting' : platformOption(platform).label} link` : ''} and invites go to every student in its batches.${
          target.some((r) => r.materialItemId) && data.materials
            ? ` ${target.filter((r) => r.materialItemId).length} attached file${target.filter((r) => r.materialItemId).length === 1 ? '' : 's'} become${target.filter((r) => r.materialItemId).length === 1 ? 's' : ''} pre-class material.`
            : ''
        } Rows with problems are skipped and stay editable.`}
        confirmLabel={`Schedule ${target.length} class${target.length === 1 ? '' : 'es'}`}
        onConfirm={scheduleNow}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        tone="danger"
        title={`Archive “${name || 'this plan'}”?`}
        description="The plan disappears from this page. Classes already scheduled from it stay as they are."
        confirmLabel="Archive plan"
        onConfirm={async () => {
          if (!planId) return;
          const r = await archivePlanAction({ planId });
          if (!r.ok) throw new Error(r.error.message);
          toast.success('Plan archived');
          router.replace('/teach/planner');
        }}
      />
    </>
  );
}

function PlanRowEditor({
  index,
  row,
  count,
  check,
  data,
  selected,
  materialInfo,
  onMaterialAdded,
  onSelect,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  index: number;
  row: PlanRow;
  count: number;
  check: RowCheck | undefined;
  data: PlannerData;
  selected: boolean;
  materialInfo: Record<string, PlanMaterial>;
  onMaterialAdded: (m: PlanMaterial) => void;
  onSelect: (on: boolean) => void;
  onChange: (p: Partial<PlanRow>) => void;
  onMove: (by: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const aiOn = aiHelpersOn(useFeatures());
  const [whoOpen, setWhoOpen] = useState(false);
  const chapter = data.subjects.flatMap((s) => s.chapters).find((c) => c.id === row.chapterId);
  const subject = data.subjects.find((s) => s.id === row.subjectId);
  const done = Boolean(row.classId);
  const students = new Set([
    ...row.batchIds.flatMap((b) => data.batches.find((x) => x.id === b)?.studentIds ?? []),
    ...row.studentIds,
  ]);
  const label = `class ${index + 1}${row.title ? ` (${row.title})` : ''}`;
  const block = check?.problems.filter((p) => p.severity === 'block') ?? [];
  const warn = check?.problems.filter((p) => p.severity === 'warn') ?? [];
  return (
    <li className="rounded-md border border-line p-3">
      <div className="grid grid-cols-[auto_minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-3 max-lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] max-sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-1 pt-2">
          <Checkbox
            aria-label={`Select ${label}`}
            checked={selected}
            disabled={done}
            onCheckedChange={(v) => onSelect(v === true)}
          />
          <span className="text-caption text-ink-3 tabular">{index + 1}</span>
        </div>
        <div className="grid gap-2">
          {chapter ? (
            <Select
              aria-label={`Topic of ${label}`}
              disabled={done}
              value={row.topicId ?? '__none'}
              onValueChange={(v) => {
                const t = chapter.topics.find((x) => x.id === v);
                onChange({
                  topicId: t?.id ?? null,
                  title:
                    t && (!row.title || chapter.topics.some((x) => x.name === row.title))
                      ? t.name
                      : row.title,
                });
              }}
              options={[
                { value: '__none', label: 'No topic (revision, test…)' },
                ...chapter.topics.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          ) : null}
          <Input
            aria-label={`Title of ${label}`}
            disabled={done}
            value={row.title}
            placeholder="Class title"
            onChange={(e) => onChange({ title: e.target.value })}
          />
          {subject && (
            <span className="text-caption text-ink-3">
              {[subject.name, chapter?.name].filter(Boolean).join(' › ')}
            </span>
          )}
        </div>
        <div className="grid gap-1">
          <DatePicker
            locale="en-IN"
            aria-label={`Date of ${label}`}
            disabled={done}
            value={row.date ? dateOf(row.date) : null}
            onValueChange={(d) => onChange({ date: d ? keyOf(d) : null })}
          />
          {row.date && <span className="text-caption text-ink-3">{weekdayName(row.date)}</span>}
        </div>
        <div className="grid gap-1">
          <TimePicker
            aria-label={`Start time of ${label}`}
            disabled={done}
            value={row.time ?? ''}
            onValueChange={(t) => onChange({ time: t || null })}
          />
          <Select
            aria-label={`Duration of ${label}`}
            disabled={done}
            value={String(row.durationMin)}
            onValueChange={(v) => onChange({ durationMin: Number(v) })}
            options={[...new Set([...DURATIONS, row.durationMin])]
              .sort((a, b) => a - b)
              .map((n) => ({ value: String(n), label: `${n} min` }))}
          />
          {row.time && (
            <span className="text-caption text-ink-3">until {endTime(row.time, row.durationMin)}</span>
          )}
        </div>
        <div className="grid gap-1">
          <div className="flex flex-wrap gap-1">
            {row.batchIds.map((b) => (
              <Chip key={b} icon={<Users aria-hidden />} tone="accent">
                {data.batches.find((x) => x.id === b)?.name ?? 'Batch'}
              </Chip>
            ))}
            {row.batchIds.length === 0 && row.studentIds.length === 0 && (
              <span className="text-small text-ink-3">Nobody yet</span>
            )}
          </div>
          <span className="text-caption text-ink-3">{students.size} students</span>
          {!done && (
            <Button size="sm" variant="ghost" onClick={() => setWhoOpen(true)}>
              Change
            </Button>
          )}
        </div>
        <div className="grid gap-2">
          <Textarea
            aria-label={`Note for ${label}`}
            disabled={done}
            value={row.note ?? ''}
            minRows={2}
            maxRows={4}
            placeholder={aiOn ? 'Note for the class (the AI uses it too)' : 'Note for the class'}
            onChange={(e) => onChange({ note: e.target.value || null })}
          />
          {data.materials && (
            <RowMaterial
              label={label}
              row={row}
              done={done}
              orgId={data.orgId}
              options={data.materials}
              info={materialInfo}
              onPick={(id) => onChange({ materialItemId: id })}
              onAdded={onMaterialAdded}
            />
          )}
        </div>
        <div className="flex flex-col items-end gap-1 max-lg:col-span-full max-lg:flex-row max-lg:justify-between">
          {done ? (
            <Button asChild size="sm" variant="ghost">
              <NextLink href={`/teach/classes/${row.classId}`}>Scheduled ✓</NextLink>
            </Button>
          ) : check?.ready ? (
            <Badge tone="success">Ready</Badge>
          ) : check ? (
            <Badge tone="warning">Needs attention</Badge>
          ) : null}
          {!done && (
            <div className="flex">
              <IconButton
                size="sm"
                label={`Move ${label} up`}
                icon={<ChevronUp />}
                disabled={index === 0}
                onClick={() => onMove(-1)}
              />
              <IconButton
                size="sm"
                label={`Move ${label} down`}
                icon={<ChevronDown />}
                disabled={index === count - 1}
                onClick={() => onMove(1)}
              />
              <IconButton
                size="sm"
                label={`Duplicate ${label} a week later`}
                icon={<Copy />}
                onClick={onDuplicate}
              />
              <IconButton size="sm" label={`Remove ${label}`} icon={<Trash2 />} onClick={onRemove} />
            </div>
          )}
        </div>
      </div>
      {!done && (block.length > 0 || warn.length > 0) && (
        <ul className="mt-2 grid gap-1 pl-9 max-sm:pl-0">
          {block.map((p) => (
            <li key={p.message} className="text-small text-danger">
              {p.message}
            </li>
          ))}
          {warn.map((p) => (
            <li key={p.message} className="text-small text-warning">
              {p.message}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={whoOpen} onOpenChange={setWhoOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Who is this class for?</DialogTitle>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <Field label="Batches">
              <Combobox
                multiple
                options={data.batches.map((b) => ({ value: b.id, label: b.name }))}
                value={row.batchIds}
                onValueChange={(v) => onChange({ batchIds: v })}
              />
            </Field>
            <Field label="Specific students" optional hint="On top of the batches.">
              <Combobox
                multiple
                options={data.students.map((s) => ({ value: s.id, label: s.name }))}
                value={row.studentIds}
                onValueChange={(v) => onChange({ studentIds: v })}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="primary" onClick={() => setWhoOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

function FillDialog({
  open,
  onOpenChange,
  data,
  existing,
  onFilled,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: PlannerData;
  existing: PlanRow[];
  onFilled: (rows: PlanRow[], checks: RowCheck[], suggestedName: string) => void;
}) {
  const [sc, setSc] = useState<{ subjectId: string | null; chapterId: string | null }>({
    subjectId: null,
    chapterId: null,
  });
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(data.today);
  const [weekdays, setWeekdays] = useState<number[]>([1, 3]);
  const [time, setTime] = useState('18:00');
  const [duration, setDuration] = useState('60');
  const [useAi, setUseAi] = useState(false);
  const aiOn = aiHelpersOn(useFeatures());
  const [pace, setPace] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [pending, setPending] = useState(false);
  const chapter = data.subjects
    .find((s) => s.id === sc.subjectId)
    ?.chapters.find((c) => c.id === sc.chapterId);

  async function fill() {
    setPending(true);
    const r = await fillFromChapterAction({
      subjectId: sc.subjectId ?? '',
      chapterId: sc.chapterId ?? '',
      topicIds,
      batchIds,
      startDate,
      weekdays,
      time,
      durationMin: Number(duration),
      existingRows: existing,
      useAi,
      pace: pace || undefined,
    }).catch(() => null);
    setPending(false);
    if (!r) return toast.error("Couldn't reach Debrief. Try again.");
    if (!r.ok) {
      const fe = Object.fromEntries(Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k, v[0]]));
      setErrors(fe);
      if (!Object.keys(fe).length) toast.error(r.error.message);
      return;
    }
    const batchNames = batchIds
      .map((b) => data.batches.find((x) => x.id === b)?.name)
      .filter(Boolean)
      .join(', ');
    onFilled(r.data.rows, r.data.checks, `${batchNames} · ${chapter?.name ?? 'Plan'}`);
    toast.success(`${r.data.rows.length} classes added to the plan`);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Fill from chapter</DialogTitle>
          <DialogDescription>
            One class per topic, on the days you pick, starting from the date you choose. Days off are
            skipped.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-small font-semibold text-ink">Batches</legend>
            <div className="flex flex-wrap gap-1.5">
              {data.batches.map((b) => (
                <Chip
                  key={b.id}
                  selected={batchIds.includes(b.id)}
                  onClick={() => {
                    const next = batchIds.includes(b.id)
                      ? batchIds.filter((x) => x !== b.id)
                      : [...batchIds, b.id];
                    setBatchIds(next);
                    if (!sc.subjectId) {
                      const linked = next.flatMap((x) => data.batchSubjects[x] ?? [])[0];
                      if (linked) setSc({ subjectId: linked, chapterId: null });
                    }
                  }}
                >
                  {b.name}
                </Chip>
              ))}
            </div>
            {errors.batchIds && (
              <p role="alert" className="text-caption text-danger">
                {errors.batchIds}
              </p>
            )}
          </fieldset>
          <SubjectChapterPicker
            subjects={data.subjects}
            value={sc}
            preferredSubjectIds={batchIds.flatMap((b) => data.batchSubjects[b] ?? [])}
            onValueChange={(v) => {
              setSc(v);
              setTopicIds([]);
            }}
            errors={{ subjectId: errors.subjectId, chapterId: errors.chapterId }}
          />
          {chapter && (
            <TopicPicker
              label="Only these topics"
              hint="Leave empty to plan every topic of the chapter."
              topics={chapter.topics}
              value={topicIds}
              onValueChange={setTopicIds}
            />
          )}
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <Field label="Start from" error={errors.startDate}>
              <DatePicker
                locale="en-IN"
                value={dateOf(startDate)}
                onValueChange={(d) => d && setStartDate(keyOf(d))}
              />
            </Field>
            <Field label="Time" error={errors.time}>
              <TimePicker value={time} onValueChange={setTime} />
            </Field>
            <Field label="Duration">
              <Select
                value={duration}
                onValueChange={setDuration}
                options={DURATIONS.map((n) => ({ value: String(n), label: `${n} min` }))}
              />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-small font-semibold text-ink">On these days</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map(([n, l]) => (
                <Chip
                  key={n}
                  selected={weekdays.includes(n)}
                  onClick={() =>
                    setWeekdays(weekdays.includes(n) ? weekdays.filter((x) => x !== n) : [...weekdays, n])
                  }
                >
                  {l}
                </Chip>
              ))}
            </div>
            {errors.weekdays && (
              <p role="alert" className="text-caption text-danger">
                {errors.weekdays}
              </p>
            )}
          </fieldset>
          {aiOn && (
            <Checkbox
              label="Let AI suggest the plan"
              description="AI orders the topics, may merge tiny ones and adds revision or practice classes where useful."
              checked={useAi}
              onCheckedChange={(v) => setUseAi(v === true)}
            />
          )}
          {useAi && (
            <Field
              label="Pace"
              optional
              hint="For example “the batch is slow with recursion; finish before 20 Dec”."
            >
              <Input value={pace} onChange={(e) => setPace(e.target.value)} maxLength={300} />
            </Field>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            loading={pending}
            iconLeft={useAi ? <Sparkles aria-hidden /> : <Layers aria-hidden />}
            onClick={() => void fill()}
          >
            Add classes to the plan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HolidaysSheet({
  open,
  onOpenChange,
  holidays,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  holidays: Holiday[];
}) {
  const router = useRouter();
  const [date, setDate] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [pending, setPending] = useState(false);
  async function add() {
    if (!date) return setErrors({ date: 'Pick a date.' });
    setPending(true);
    const r = await addHolidayAction({ date, label }).catch(() => null);
    setPending(false);
    if (!r || !r.ok) {
      setErrors(
        r && !r.ok
          ? Object.fromEntries(Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k, v[0]]))
          : {},
      );
      if (!r) toast.error("Couldn't reach Debrief. Try again.");
      return;
    }
    toast.success(`${label} added`);
    setDate(null);
    setLabel('');
    setErrors({});
    router.refresh();
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" size="sm">
        <SheetHeader>
          <SheetTitle>Days off</SheetTitle>
          <SheetDescription>
            Holidays and exam days. The planner skips them and flags classes that fall on them.
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="grid content-start gap-4">
          <div className="grid gap-3">
            <Field label="Date" error={errors.date}>
              <DatePicker
                locale="en-IN"
                value={date ? dateOf(date) : null}
                onValueChange={(d) => setDate(d ? keyOf(d) : null)}
              />
            </Field>
            <Field label="What is it?" error={errors.label}>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Diwali"
                maxLength={80}
              />
            </Field>
            <Button
              variant="primary"
              loading={pending}
              iconLeft={<Plus aria-hidden />}
              onClick={() => void add()}
            >
              Add day off
            </Button>
          </div>
          {holidays.length === 0 ? (
            <p className="text-small text-ink-3">No days off yet.</p>
          ) : (
            <ul className="grid gap-2">
              {holidays.map((h) => (
                <li
                  key={h.date}
                  className="flex items-center justify-between gap-2 rounded-sm border border-line px-3 py-2"
                >
                  <span className="text-small">
                    <b className="text-ink">{h.label}</b>{' '}
                    <span className="text-ink-3">{shortDate(h.date)}</span>
                  </span>
                  <IconButton
                    size="sm"
                    label={`Remove ${h.label}`}
                    icon={<Trash2 />}
                    onClick={async () => {
                      const r = await removeHolidayAction({ date: h.date }).catch(() => null);
                      if (!r || !r.ok) return toast.error("Couldn't remove it. Try again.");
                      router.refresh();
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
