'use client';

import { Bot, Check, ListChecks, Pencil, Plus, Sparkles, Upload, Video, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CheckboxCard,
  Checkbox,
  Chip,
  DifficultyPicker,
  IconButton,
  InfoTip,
  Input,
  Select,
  Textarea,
  cn,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { fmtClock, fmtMinutes, parseClock } from '@/features/recording/ui';
import { submitReviewAction } from '../actions';
import { CONTENT_TYPE_OPTIONS, EMPHASIS_CHIPS, SECTION_OPTIONS } from '../schemas';
import type { TeacherSummaryData } from '../server/service';
import { ClassIdentityStep } from './class-identity-step';

type Mode = 'auto' | 'check' | 'manual';
type Difficulty = 'easy' | 'medium' | 'hard' | 'mixed';
type SectionKey = (typeof SECTION_OPTIONS)[number]['key'];
type ContentType = (typeof CONTENT_TYPE_OPTIONS)[number]['value'];

interface Row {
  key: string;
  id?: string;
  title: string;
  start: string;
  end: string;
  syllabusTopicId: string | null;
}

const MODES: { id: Mode; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'auto', label: 'Let AI decide', hint: 'AI finds the topics for you', icon: <Sparkles /> },
  { id: 'check', label: 'Check AI’s list', hint: 'Rename, merge or add topics', icon: <Pencil /> },
  { id: 'manual', label: 'My own list', hint: 'Tick or type each topic', icon: <ListChecks /> },
];

let keySeq = 0;
const nextKey = () => `k${++keySeq}`;
const NONE = '__none__';

function Step({ n, title, hint, info, children }: { n: number; title: string; hint?: string; info?: string; children: ReactNode }) {
  return (
    <Card>
      <CardBody>
        <section aria-labelledby={`qr-step-${n}`} className="grid gap-4">
          <div className="flex items-start gap-3">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-small font-bold text-accent-ink">
              {n}
            </span>
            <div className="grid gap-0.5">
              <h3 id={`qr-step-${n}`} className="flex items-center gap-1 text-h4">
                {title}
                {info && <InfoTip label={title}>{info}</InfoTip>}
              </h3>
              {hint && <p className="text-small text-ink-3">{hint}</p>}
            </div>
          </div>
          {children}
        </section>
      </CardBody>
    </Card>
  );
}

/**
 * The quick review after processing (prototype: post-class form). Nothing is generated or shared until the teacher
 * answers: how to find topics (three modes), what to emphasise, sections, content to create now.
 */
export function QuickReview({ data, onCancel }: { data: TeacherSummaryData; onCancel?: () => void }) {
  const router = useRouter();
  const durationSec = data.capture?.durationSec ?? data.recording?.durationSec ?? 3600;
  const hasPlanned = data.plannedTopicIds.length > 0;
  const [mode, setMode] = useState<Mode>(data.cls.reviewMode ?? (hasPlanned ? 'check' : 'auto'));
  const [rows, setRows] = useState<Row[]>(() =>
    data.topics.map((t) => ({ key: nextKey(), id: t.id, title: t.title, start: fmtClock(t.startSec), end: fmtClock(t.endSec), syllabusTopicId: t.syllabusTopicId })),
  );
  const [manual, setManual] = useState<Row[]>(() =>
    data.syllabus
      .filter((s) => data.plannedTopicIds.includes(s.id))
      .map((s) => ({ key: nextKey(), title: s.name, start: '', end: '', syllabusTopicId: s.id })),
  );
  const [newTopic, setNewTopic] = useState('');
  const [notes, setNotes] = useState(data.cls.notes);
  const [sections, setSections] = useState<Record<SectionKey, boolean>>(data.cls.sections);
  const [types, setTypes] = useState<ContentType[]>(() =>
    data.cls.contentTypes.filter((t): t is ContentType => CONTENT_TYPE_OPTIONS.some((o) => o.value === t)).length
      ? data.cls.contentTypes.filter((t): t is ContentType => CONTENT_TYPE_OPTIONS.some((o) => o.value === t))
      : ['quiz', 'flashcards'],
  );
  const [difficulty, setDifficulty] = useState<Difficulty>((data.cls.difficulty as Difficulty) ?? 'mixed');
  const [errors, setErrors] = useState<{ topics?: string; sections?: string }>({});
  const [busy, setBusy] = useState(false);

  const syllabusOptions = [{ value: NONE, label: 'Not in the syllabus' }, ...data.syllabus.map((s) => ({ value: s.id, label: s.name }))];
  const contentOn = sections.content && data.features.aiContent;
  const n = mode === 'manual' ? manual.length : mode === 'check' ? rows.filter((r) => r.title.trim()).length : data.topics.length;

  const updateRow = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const merge = (i: number) =>
    setRows((list) => {
      const a = list[i];
      const b = list[i + 1];
      if (!a || !b) return list;
      const merged: Row = { ...a, title: `${a.title} & ${b.title}`, end: b.end || a.end, syllabusTopicId: a.syllabusTopicId ?? b.syllabusTopicId };
      toast.info('Topics merged. Rename it if you like.');
      return [...list.slice(0, i), merged, ...list.slice(i + 2)];
    });

  const submit = async () => {
    const list = mode === 'check' ? rows : mode === 'manual' ? manual : [];
    const nextErrors: typeof errors = {};
    if (mode !== 'auto' && !list.some((r) => r.title.trim())) nextErrors.topics = mode === 'manual' ? 'Tick or add at least one topic.' : 'Keep at least one topic with a name.';
    const badTime = list.find((r) => (r.start && parseClock(r.start) === null) || (r.end && parseClock(r.end) === null));
    if (badTime) nextErrors.topics = `Use minutes:seconds for “${badTime.title || 'a topic'}”, like 12:30.`;
    if (!Object.values(sections).some(Boolean)) nextErrors.sections = 'Keep at least one section.';
    setErrors(nextErrors);
    if (nextErrors.topics || nextErrors.sections) return;
    setBusy(true);
    const res = await submitReviewAction({
      classId: data.cls.id,
      mode,
      topics: list
        .filter((r) => r.title.trim())
        .map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          title: r.title.trim(),
          startSec: r.start ? parseClock(r.start) : null,
          endSec: r.end ? parseClock(r.end) : null,
          syllabusTopicId: r.syllabusTopicId,
        })),
      notes,
      sections,
      contentTypes: contentOn ? types : [],
      difficulty,
    });
    setBusy(false);
    if (!res.ok) {
      const fe = res.error.fieldErrors;
      if (fe?.topics || fe?.sections) setErrors({ topics: fe.topics?.[0], sections: fe.sections?.[0] });
      toast.error(res.error.message);
      return;
    }
    toast.success('Writing the summary. This takes about a minute.');
    router.refresh();
  };

  const capture = data.capture;
  // Step 1 only before the first review (the class's details are fixed once the summary is written).
  const s0 = data.cls.status === 'needs_review' ? 1 : 0;
  const totalTalk = capture?.speakers.reduce((s, x) => s + x.talkSec, 0) || 1;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-4">
        {s0 === 1 && (
          <Step n={1} title="Who and what was this class?" hint="We filled this in from the class. Change it if it’s wrong.">
            <ClassIdentityStep data={data} />
          </Step>
        )}
        <Step n={1 + s0} title="How should we find the topics?" info="Topics split the recording into parts, each with its own summary and link to your syllabus. Let AI decide is quickest; pick another option if the AI often gets your topics wrong.">
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How to find topics">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                onClick={() => setMode(m.id)}
                className={cn(
                  'grid justify-items-start gap-1 rounded-md border p-3 text-left transition-colors focus-visible:focus-ring [&_svg]:size-5',
                  mode === m.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface hover:border-line-strong',
                )}
              >
                {m.icon}
                <b className="text-small text-ink">{m.label}</b>
                {/* ink-3 is too faint on the selected card's accent-soft background (contrast). */}
                <span className={cn('text-caption', mode === m.id ? 'text-ink-2' : 'text-ink-3')}>{m.hint}</span>
              </button>
            ))}
          </div>

          {mode === 'auto' && (
            <div className="grid gap-2">
              <p className="text-small text-ink-2">The AI splits the recording into topics and links each one to your syllabus. You can still edit topics later.</p>
              {data.topics.length === 0 ? (
                <p className="text-small text-ink-3">The AI is still finding topics. You can go ahead; it finishes them while writing.</p>
              ) : (
                <ol className="grid gap-1.5">
                  {data.topics.map((t, i) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2 text-small">
                      <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-caption font-bold">{i + 1}</span>
                      <b className="text-ink">{t.title}</b>
                      <span className="font-mono text-caption text-ink-3">
                        {fmtClock(t.startSec)}–{fmtClock(t.endSec)}
                      </span>
                      {t.syllabusTopicName ? <Badge tone="accent" size="sm">{t.syllabusTopicName}</Badge> : <Badge size="sm">Not in syllabus</Badge>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {mode === 'check' && (
            <div className="grid gap-3">
              <p className="text-small text-ink-2">Rename, merge, remove or add topics, and link each to the syllabus. Times are minutes:seconds into the recording.</p>
              {rows.length === 0 && <p className="text-small text-ink-3">No topics. Add one below.</p>}
              <ol className="grid gap-3">
                {rows.map((r, i) => (
                  <li key={r.key} className="grid gap-2 rounded-md border border-line p-3 md:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,180px)_auto] md:items-center md:border-0 md:p-0">
                    <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-caption font-bold">{i + 1}</span>
                    <Input aria-label={`Topic ${i + 1} name`} value={r.title} placeholder="Topic name" onChange={(e) => updateRow(r.key, { title: e.target.value })} />
                    <span className="flex items-center gap-1">
                      <Input className="w-20 font-mono" aria-label="Starts at" placeholder="0:00" value={r.start} onChange={(e) => updateRow(r.key, { start: e.target.value })} />
                      <span className="text-ink-3">–</span>
                      <Input className="w-20 font-mono" aria-label="Ends at" placeholder="10:00" value={r.end} onChange={(e) => updateRow(r.key, { end: e.target.value })} />
                    </span>
                    {data.features.syllabus ? (
                      <Select aria-label="Syllabus topic" options={syllabusOptions} value={r.syllabusTopicId ?? NONE} onValueChange={(v) => updateRow(r.key, { syllabusTopicId: v === NONE ? null : v })} />
                    ) : (
                      <span />
                    )}
                    <span className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className={i < rows.length - 1 ? undefined : 'invisible'}
                        aria-hidden={i < rows.length - 1 ? undefined : true}
                        tabIndex={i < rows.length - 1 ? undefined : -1}
                        onClick={() => merge(i)}
                      >
                        Merge ↓
                      </Button>
                      <IconButton label="Remove topic" icon={<X />} onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))} />
                    </span>
                  </li>
                ))}
              </ol>
              <div>
                <Button
                  size="sm"
                  iconLeft={<Plus />}
                  onClick={() => {
                    const last = rows[rows.length - 1];
                    setRows((list) => [...list, { key: nextKey(), title: '', start: last?.end ?? '', end: fmtClock(durationSec), syllabusTopicId: null }]);
                  }}
                >
                  Add a topic
                </Button>
              </div>
            </div>
          )}

          {mode === 'manual' && (
            <div className="grid gap-3">
              <p className="text-small text-ink-2">Tick what you covered and add anything else. Times are optional; without them the AI finds where each topic starts.</p>
              {data.syllabus.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {data.syllabus.map((s) => {
                    const on = manual.some((m) => m.syllabusTopicId === s.id);
                    return (
                      <Chip
                        key={s.id}
                        selected={on}
                        icon={on ? <Check /> : <Plus />}
                        onClick={() =>
                          setManual((list) => (on ? list.filter((m) => m.syllabusTopicId !== s.id) : [...list, { key: nextKey(), title: s.name, start: '', end: '', syllabusTopicId: s.id }]))
                        }
                      >
                        {s.name}
                      </Chip>
                    );
                  })}
                </div>
              )}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTopic.trim()) return;
                  setManual((list) => [...list, { key: nextKey(), title: newTopic.trim(), start: '', end: '', syllabusTopicId: null }]);
                  setNewTopic('');
                }}
              >
                <Input className="flex-1" aria-label="New topic" placeholder="Type a topic, e.g. Recap of last week's quiz" value={newTopic} onChange={(e) => setNewTopic(e.target.value)} />
                <Button type="submit" iconLeft={<Plus />}>
                  Add
                </Button>
              </form>
              <ol className="grid gap-2">
                {manual.map((m, i) => (
                  <li key={m.key} className="flex flex-wrap items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-caption font-bold">{i + 1}</span>
                    <b className="min-w-0 flex-1 text-small">{m.title}</b>
                    <Badge size="sm" tone={m.syllabusTopicId ? 'accent' : 'neutral'}>
                      {m.syllabusTopicId ? 'Syllabus' : 'New topic'}
                    </Badge>
                    <Input className="w-20 font-mono" aria-label={`${m.title} starts at`} placeholder="from" value={m.start} onChange={(e) => setManual((l) => l.map((x) => (x.key === m.key ? { ...x, start: e.target.value } : x)))} />
                    <Input className="w-20 font-mono" aria-label={`${m.title} ends at`} placeholder="to" value={m.end} onChange={(e) => setManual((l) => l.map((x) => (x.key === m.key ? { ...x, end: e.target.value } : x)))} />
                    <IconButton label="Remove topic" icon={<X />} onClick={() => setManual((l) => l.filter((x) => x.key !== m.key))} />
                  </li>
                ))}
              </ol>
            </div>
          )}
          {errors.topics && (
            <p role="alert" className="text-small text-danger">
              {errors.topics}
            </p>
          )}
        </Step>

        <Step n={2 + s0} title="Anything the AI should emphasise?" hint="Optional. Used for the summary, action items and content." info="Tell the AI what matters most, like a common mistake or an upcoming exam. The chips add common requests to your note.">
          <Textarea aria-label="Notes for the AI" value={notes} maxLength={2000} placeholder="e.g. Focus on the visited-set bug. Mention it's on the mid-term." onChange={(e) => setNotes(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {EMPHASIS_CHIPS.map((c) => (
              <Chip
                key={c}
                icon={<Plus />}
                onClick={() => setNotes((v) => `${v.replace(/\s*$/, '')}${v.trim() ? (/[.!?]$/.test(v.trim()) ? ' ' : '. ') : ''}${c}.`)}
              >
                {c}
              </Chip>
            ))}
          </div>
        </Step>

        <Step n={3 + s0} title="What should this class include?" hint="Students only ever see sections you keep and share. You can change this later.">
          <div className="grid gap-2">
            {SECTION_OPTIONS.map((s) => (
              <CheckboxCard
                key={s.key}
                label={s.label}
                description={s.description}
                checked={sections[s.key]}
                onCheckedChange={(v) => setSections((cur) => ({ ...cur, [s.key]: v === true }))}
              />
            ))}
          </div>
          {errors.sections && (
            <p role="alert" className="text-small text-danger">
              {errors.sections}
            </p>
          )}
        </Step>

        {data.features.aiContent && (
          <Step n={4 + s0} title="Create learning content now?" hint="Made from the topics above, ready to review before you assign it.">
            {contentOn ? (
              <div className="grid gap-4">
                <div className="flex flex-wrap gap-4">
                  {CONTENT_TYPE_OPTIONS.map((t) => (
                    <Checkbox
                      key={t.value}
                      label={t.label}
                      checked={types.includes(t.value)}
                      onCheckedChange={(v) => setTypes((cur) => (v === true ? [...cur, t.value] : cur.filter((x) => x !== t.value)))}
                    />
                  ))}
                </div>
                {data.features.difficulty && (
                  <div className="grid gap-1">
                    <DifficultyPicker allowMixed value={difficulty} onValueChange={setDifficulty} label="Difficulty of the content" />
                    <span className="text-caption text-ink-3">
                      {difficulty === 'mixed' ? 'Quiz questions go from easy to hard. Practice sets and flashcards are medium.' : `Everything is ${difficulty}.`}
                    </span>
                  </div>
                )}
                <p className="text-caption text-ink-3">You can create more any time from the Content tab.</p>
              </div>
            ) : (
              <p className="text-small text-ink-3">Learning content is turned off in step 3.</p>
            )}
          </Step>
        )}

        <Card>
          <CardBody>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-small text-ink-2">
                Debrief will write {mode === 'auto' && n === 0 ? 'the' : n} topic summar{n === 1 ? 'y' : 'ies'}
                {sections.todos ? ', action items' : ''}
                {contentOn && types.length ? ` and ${types.length} content item${types.length === 1 ? '' : 's'}` : ''}.
              </p>
              <div className="flex flex-wrap gap-2">
                {onCancel && <Button onClick={onCancel}>Back to class</Button>}
                <Button variant="primary" iconLeft={<Sparkles />} loading={busy} loadingText="Starting…" onClick={submit}>
                  Write summary and content
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>

      {capture && (
        <aside className="grid gap-4 rounded-md border border-line bg-surface p-4 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]" aria-label="What we captured">
          <h3 className="text-h4">What we captured</h3>
          <dl className="grid grid-cols-3 gap-2">
            {[
              ['Length', fmtMinutes(capture.durationSec)],
              ['Speakers', String(capture.speakers.length)],
              ['Questions', String(capture.questions)],
            ].map(([k, v]) => (
              <div key={k} className="grid gap-0.5">
                <dt className="eyebrow">{k}</dt>
                <dd className="font-display text-h3">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="flex items-center gap-1.5 text-small text-ink-2">
            {capture.source === 'bot' ? <Bot aria-hidden className="size-4" /> : capture.source === 'upload' ? <Upload aria-hidden className="size-4" /> : <Video aria-hidden className="size-4" />}
            {capture.source === 'upload' ? (capture.filename ?? 'Uploaded recording') : capture.source === 'bot' ? 'Recorded by the bot' : 'Class recorder'} · {capture.lines} transcript lines · {data.topics.length} topics detected
          </p>
          {capture.speakers.length > 0 && (
            <div className="grid gap-1.5">
              <span className="eyebrow">Who spoke</span>
              <div className="flex flex-wrap gap-1.5">
                {capture.speakers.map((s) => (
                  <Chip key={s.name} icon={<Avatar name={s.name} size="xs" decorative />}>
                    {s.name.split(' ')[0]} · {Math.round((s.talkSec / totalTalk) * 100)}%
                  </Chip>
                ))}
              </div>
              {capture.silent.length > 0 && <span className="text-caption text-ink-3">Joined but did not speak: {capture.silent.map((s) => s.split(' ')[0]).join(', ')}</span>}
            </div>
          )}
          {capture.attendance && (
            <div className="grid gap-1.5">
              <span className="eyebrow flex items-center gap-1">
                Attendance (AI)
                <InfoTip label="Attendance (AI)">Worked out from who joined the meeting and for how long. Students in the batch who never joined are marked absent.</InfoTip>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['present', 'late', 'absent', 'excused'] as const)
                  .filter((k) => capture.attendance?.[k])
                  .map((k) => (
                    <Badge key={k} tone={k === 'present' ? 'success' : k === 'late' ? 'warning' : k === 'absent' ? 'danger' : 'info'}>
                      {capture.attendance?.[k]} {k}
                    </Badge>
                  ))}
              </div>
              <span className="text-caption text-ink-3">You can correct it on the Attendance tab.</span>
            </div>
          )}
          {capture.planned.length > 0 && (
            <div className="grid gap-1.5">
              <span className="eyebrow">You planned</span>
              <div className="flex flex-wrap gap-1.5">
                {capture.planned.map((p) => (
                  <Badge key={p} tone="accent">
                    {p}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
