'use client';

import { Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  InfoTip,
  NumberInput,
  SegmentedControl,
  Select,
  Slider,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { type DifficultyChoice } from '@/features/difficulty';
import { DifficultyField } from '@/features/difficulty/ui';
import { startGenerationAction } from '../actions';
import { distribute } from '../lib/sanitize';
import { TONES, type GeneratableType, type Tone } from '../schemas';

/** Question types the AI can write (same labels as the quiz builder). */
const KIND_LABELS = {
  single: 'One answer',
  multi: 'Several answers',
  true_false: 'True or false',
  short: 'Short answer',
  numeric: 'Number',
  long: 'Long answer',
} as const;
type QuestionKindKey = keyof typeof KIND_LABELS;
const KINDS = Object.keys(KIND_LABELS) as QuestionKindKey[];

/** Syllabus tree and classes, as the library pages pass them (structural, no cross-feature import). */
export interface GenerateSyllabus {
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
  }[];
}
export interface GenerateClass {
  id: string;
  title: string;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
}
export interface GenerateTypeMeta {
  label: string;
  unit: string | null;
  defaultCount: number;
  itemDifficulty: boolean;
}

export interface GenerateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: GeneratableType;
  /** Label, unit and defaults of the content type. */
  meta: GenerateTypeMeta;
  context: {
    classId?: string | null;
    subjectId?: string | null;
    chapterId?: string | null;
    topicId?: string | null;
  };
  syllabus: GenerateSyllabus;
  classes: GenerateClass[];
  difficultyOn: boolean;
  /** Editor URL for "Start from scratch", for where the teacher pointed the dialog. */
  scratchHref: (where: {
    classId: string | null;
    subjectId: string | null;
    chapterId: string | null;
  }) => string;
}

type Source = 'class' | 'topic' | 'text';

interface TopicOption {
  id: string;
  name: string;
  inClass: boolean;
}

function chapterOf(syllabus: GenerateSyllabus, chapterId: string | null | undefined) {
  for (const s of syllabus.subjects) {
    const c = s.chapters.find((x) => x.id === chapterId);
    if (c) return { subject: s, chapter: c };
  }
  return null;
}

function chapterOfTopic(syllabus: GenerateSyllabus, topicId: string | null | undefined) {
  for (const s of syllabus.subjects) {
    for (const c of s.chapters) if (c.topics.some((t) => t.id === topicId)) return { subject: s, chapter: c };
  }
  return null;
}

/**
 * "New study notes / flashcards / …" configure step (prototype openConfigure): where it's from, which topics and how
 * much of each (weight sliders), how many, difficulty, tone. "Create with AI" starts a background job and opens the
 * draft; "Start from scratch" opens the empty editor.
 */
export function GenerateDialog({
  open,
  onOpenChange,
  type,
  meta,
  context,
  syllabus,
  classes,
  difficultyOn,
  scratchHref: scratchHrefFor,
}: GenerateDialogProps) {
  const router = useRouter();
  const initialChapter =
    chapterOf(syllabus, context.chapterId) ??
    chapterOfTopic(syllabus, context.topicId) ??
    (context.subjectId
      ? (() => {
          const s = syllabus.subjects.find((x) => x.id === context.subjectId);
          const c = s?.chapters[0];
          return s && c ? { subject: s, chapter: c } : null;
        })()
      : null);
  const firstSubject = syllabus.subjects[0];
  const [source, setSource] = useState<Source>(
    context.classId ? 'class' : syllabus.subjects.length ? 'topic' : 'text',
  );
  const [classId, setClassId] = useState<string | null>(context.classId ?? classes[0]?.id ?? null);
  const [subjectId, setSubjectId] = useState<string | null>(
    initialChapter?.subject.id ?? firstSubject?.id ?? null,
  );
  const [chapterId, setChapterId] = useState<string | null>(
    initialChapter?.chapter.id ?? firstSubject?.chapters[0]?.id ?? null,
  );
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [count, setCount] = useState<number | null>(meta.defaultCount || 5);
  const [kinds, setKinds] = useState<QuestionKindKey[]>(['single', 'true_false']);
  const [difficulty, setDifficulty] = useState<DifficultyChoice>(type === 'quiz' ? 'mixed' : 'medium');
  const [tone, setTone] = useState<Tone>('friendly');
  const [text, setText] = useState('');
  const [instructions, setInstructions] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const cls = classes.find((c) => c.id === classId) ?? null;
  const options: TopicOption[] = useMemo(() => {
    const out: TopicOption[] = [];
    if (source === 'class' && cls) {
      const ch = chapterOf(syllabus, cls.chapterId);
      for (const id of cls.topicIds) {
        const name = chapterOfTopic(syllabus, id)?.chapter.topics.find((t) => t.id === id)?.name;
        if (name) out.push({ id, name, inClass: true });
      }
      for (const t of ch?.chapter.topics ?? [])
        if (!out.some((o) => o.id === t.id)) out.push({ ...t, inClass: false });
      return out;
    }
    if (source === 'topic')
      return (chapterOf(syllabus, chapterId)?.chapter.topics ?? []).map((t) => ({ ...t, inClass: false }));
    return out;
  }, [source, cls, chapterId, syllabus]);

  // Ticked topics and weights: the teacher's choices, else the default (class topics, the topic they came from, or all).
  const isSelected = (o: TopicOption) =>
    selected[o.id] ?? (context.topicId ? o.id === context.topicId : source === 'class' ? o.inClass : true);
  const weightOf = (id: string) => weights[id] ?? 50;

  const ids = options.filter(isSelected).map((o) => o.id);
  const total = ids.reduce((s, id) => s + weightOf(id), 0);
  const pctOf = (id: string) => (ids.includes(id) && total ? Math.round((weightOf(id) / total) * 100) : 0);
  const n = count ?? 1;

  const preview = (() => {
    if (source === 'text')
      return text.trim().length >= 40
        ? `Will create ${meta.label.toLowerCase()} from your text.`
        : 'Paste at least a few sentences.';
    if (!ids.length) return 'Pick at least one topic.';
    const level = difficultyOn && difficulty !== 'mixed' ? `${difficulty} ` : '';
    const split = meta.unit
      ? distribute(n, ids, Object.fromEntries(ids.map((id) => [id, weightOf(id)])))
          .filter((x) => x.n)
          .map((x) => `${options.find((o) => o.id === x.id)?.name ?? ''} ${x.n}`)
          .join(' · ')
      : '';
    return `Will create ${level}${meta.label.toLowerCase()}${meta.unit ? ` with ${n} ${meta.unit}` : ''}${split ? `: ${split}` : ''}.`;
  })();

  const start = useAction(startGenerationAction, {
    onSuccess: (data) => {
      toast.success(`${meta.label} is being written. It lands as a draft for you to check.`);
      onOpenChange(false);
      router.push(`/teach/library/${data.itemId}`);
    },
    onError: (e) => {
      const fe: Record<string, string> = {};
      for (const [k, v] of Object.entries(e.fieldErrors ?? {})) if (v[0]) fe[k] = v[0];
      setErrors(fe);
      toast.error(e.message || 'Couldn’t start the AI');
    },
  });

  const submit = () => {
    setErrors({});
    void start.execute({
      type,
      source,
      classId: source === 'class' ? classId : null,
      subjectId: source === 'class' ? (cls?.subjectId ?? null) : subjectId,
      chapterId: source === 'class' ? (cls?.chapterId ?? null) : chapterId,
      topicIds: source === 'text' ? [] : ids,
      weights: source === 'text' ? undefined : Object.fromEntries(ids.map((id) => [id, weightOf(id)])),
      text: source === 'text' ? text : null,
      count: n,
      questionKinds: type === 'quiz' ? kinds : ['single'],
      difficulty: difficultyOn ? difficulty : null,
      tone,
      instructions: instructions.trim() || null,
    });
  };

  const subject = syllabus.subjects.find((s) => s.id === subjectId);
  const scratchHref = scratchHrefFor({ classId: source === 'class' ? classId : null, subjectId, chapterId });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>New {meta.label.toLowerCase()}</DialogTitle>
          <DialogDescription>
            The AI drafts it from what you pick here. It opens as a draft so you can check it before sharing.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-5">
          <Field label="Make it from">
            <SegmentedControl<Source>
              aria-label="Make it from"
              value={source}
              onValueChange={(v) => {
                setSource(v);
                setSelected({});
              }}
              options={[
                { value: 'class', label: 'A class', disabled: classes.length === 0 },
                { value: 'topic', label: 'Syllabus topics', disabled: syllabus.subjects.length === 0 },
                { value: 'text', label: 'Pasted text' },
              ]}
            />
          </Field>

          {source === 'class' ? (
            <Field label="Class" error={errors.classId} hint="Uses the class summary, topics and transcript.">
              <Select
                value={classId ?? undefined}
                onValueChange={(v) => {
                  setClassId(v);
                  setSelected({});
                }}
                options={classes.map((c) => ({ value: c.id, label: c.title }))}
                placeholder="Pick a class"
              />
            </Field>
          ) : null}

          {source === 'topic' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subject">
                <Select
                  value={subjectId ?? undefined}
                  onValueChange={(v) => {
                    setSubjectId(v);
                    setChapterId(syllabus.subjects.find((s) => s.id === v)?.chapters[0]?.id ?? null);
                    setSelected({});
                  }}
                  options={syllabus.subjects.map((s) => ({ value: s.id, label: s.name }))}
                />
              </Field>
              <Field label="Chapter">
                <Select
                  value={chapterId ?? undefined}
                  onValueChange={(v) => {
                    setChapterId(v);
                    setSelected({});
                  }}
                  options={(subject?.chapters ?? []).map((c) => ({ value: c.id, label: c.name }))}
                />
              </Field>
            </div>
          ) : null}

          {source === 'text' ? (
            <Field
              label="Paste your material"
              error={errors.text}
              hint="Notes, a textbook passage or a transcript."
            >
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                minRows={6}
                maxLength={30_000}
                showCount
              />
            </Field>
          ) : (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="eyebrow inline-flex items-center gap-1">
                  How much of each topic
                  <InfoTip label="About topic weightage">
                    Move a slider to give a topic more or fewer {meta.unit ?? 'parts'}. Only ticked topics are
                    used.
                  </InfoTip>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setWeights(Object.fromEntries(options.map((o) => [o.id, 50])))}
                >
                  Even out
                </Button>
              </div>
              {options.length === 0 ? (
                <p className="text-small text-ink-3">
                  This chapter has no topics yet. Add them in your syllabus.
                </p>
              ) : (
                <ul className="grid gap-2">
                  {options.map((o) => (
                    <li
                      key={o.id}
                      className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 rounded-sm border border-line p-2.5 sm:grid-cols-[auto_minmax(0,1fr)_180px_48px]"
                    >
                      <Checkbox
                        checked={isSelected(o)}
                        onCheckedChange={(v) => setSelected((s) => ({ ...s, [o.id]: v === true }))}
                        aria-label={`Include ${o.name}`}
                      />
                      <span className="min-w-0 text-small font-semibold text-ink">
                        {o.name}
                        {o.inClass ? (
                          <span className="ml-1.5 font-normal text-ink-3">· taught in class</span>
                        ) : null}
                      </span>
                      <Slider
                        className="col-span-2 sm:col-span-1"
                        aria-label={`Weight for ${o.name}`}
                        min={0}
                        max={100}
                        step={5}
                        value={[weightOf(o.id)]}
                        disabled={!isSelected(o)}
                        onValueChange={(v) => setWeights((w) => ({ ...w, [o.id]: v[0] ?? 0 }))}
                      />
                      <span className="hidden text-right font-mono text-small text-ink-2 tabular sm:block">
                        {pctOf(o.id)}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {errors.topicIds ? <p className="text-small text-danger">{errors.topicIds}</p> : null}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {meta.unit ? (
              <Field label={`Number of ${meta.unit}`} error={errors.count}>
                <NumberInput value={count} onValueChange={setCount} min={1} max={40} />
              </Field>
            ) : null}
            <Field label="Tone">
              <Select
                value={tone}
                onValueChange={(v) => setTone(v as Tone)}
                options={Object.entries(TONES).map(([value, label]) => ({ value, label }))}
              />
            </Field>
          </div>

          {type === 'quiz' ? (
            <Field label="Question types">
              <div className="flex flex-wrap gap-2">
                {KINDS.map((k) => (
                  <Chip
                    key={k}
                    selected={kinds.includes(k)}
                    onClick={() =>
                      setKinds((cur) => {
                        const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
                        return next.length ? next : ['single'];
                      })
                    }
                  >
                    {KIND_LABELS[k]}
                  </Chip>
                ))}
              </div>
            </Field>
          ) : null}

          <DifficultyField
            enabled={difficultyOn && (type === 'quiz' || meta.itemDifficulty)}
            value={difficulty}
            onValueChange={setDifficulty}
            allowMixed={type === 'quiz'}
            hint={
              difficulty === 'mixed'
                ? 'Mixed goes from easy to hard (about 30% easy, 40% medium, 30% hard).'
                : undefined
            }
          />

          <Field label="Anything else for the AI" optional>
            <Textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              minRows={2}
              maxLength={1_000}
              placeholder="e.g. Use Indian examples. Include one question on time complexity."
            />
          </Field>

          <p className="rounded-sm bg-surface-2 p-3 text-small text-ink-2" aria-live="polite">
            {preview}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => router.push(scratchHref)}>
            Start from scratch
          </Button>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            iconLeft={<Sparkles aria-hidden />}
            loading={start.isPending}
            onClick={submit}
          >
            Create with AI
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
