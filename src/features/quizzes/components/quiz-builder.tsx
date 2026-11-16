'use client';

import { ArrowLeft, Check, Play, Plus, Save, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Chip,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DifficultyBadge,
  DifficultyMix,
  EmptyState,
  Field,
  InfoTip,
  Input,
  NumberInput,
  RadioGroup,
  Select,
  Slider,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { balanceLevels, isBalanced, mixOf, mixText, overallLevel, type DifficultyChoice } from '@/features/difficulty';
import { DifficultyField } from '@/features/difficulty/ui';
import { useAction } from '@/lib/actions/use-action';
import type { ActionResult } from '@/lib/result';
import { saveQuizAction } from '../actions';
import { timeLabel } from '../lib/timer';
import {
  QUESTION_KIND_LABELS,
  QUESTION_KINDS_ORDER,
  questionProblem,
  type QuestionData,
  type QuestionKindKey,
  type QuizSettings,
} from '../schemas';
import {
  blankQuestion,
  changeKind,
  distribute,
  duplicate,
  previewAttempt,
  toInput,
  withKeys,
  type DraftQuestion,
} from './builder-model';
import { QuestionCard } from './question-card';
import { QuizRunner } from './quiz-runner';

export interface BuilderSyllabus {
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: { id: string; name: string }[] }[];
  }[];
}

export interface BuilderClass {
  id: string;
  title: string;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
}

export interface BuilderInitial {
  itemId: string | null;
  title: string;
  instructions: string | null;
  classId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicIds: string[];
  status: 'draft' | 'ready' | 'archived';
  settings: QuizSettings;
  questions: QuestionData[];
  attemptCount: number;
}

type DraftFn = (input: {
  classId?: string | null;
  topicIds: string[];
  weights?: Record<string, number>;
  count: number;
  kinds: QuestionKindKey[];
  difficulty?: DifficultyChoice | null;
  avoid: string[];
}) => Promise<ActionResult<QuestionData[]>>;

type RegenerateFn = (input: {
  classId?: string | null;
  topicIds: string[];
  kind: QuestionKindKey;
  prompt: string;
  topicId?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | null;
  instruction: 'easier' | 'harder' | 'regenerate';
}) => Promise<ActionResult<QuestionData>>;

export interface QuizBuilderProps {
  initial: BuilderInitial;
  syllabus: BuilderSyllabus;
  classes: BuilderClass[];
  difficultyOn: boolean;
  aiOn: boolean;
  draftQuestions?: DraftFn;
  regenerateQuestion?: RegenerateFn;
  backHref: string;
  /** Open "Preview as a student" straight away (the library's drawer links here with `?preview=1`). */
  initialPreview?: boolean;
}

const TIMER_OPTIONS = [
  { value: 'none', label: 'No timer' },
  { value: 'quiz', label: 'Whole quiz' },
  { value: 'question', label: 'Per question' },
  { value: 'both', label: 'Both' },
];
const ATTEMPT_OPTIONS = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '5', label: '5' },
  { value: '0', label: 'Unlimited' },
];
const RESULT_OPTIONS = [
  { value: 'immediately', label: 'Straight after submitting' },
  { value: 'after_due', label: 'After the quiz closes' },
  { value: 'never', label: 'Never (only you see them)' },
];
const NONE = '__none';

/** Full-page quiz builder (prototype `qbPage`). */
export function QuizBuilder({
  initial,
  syllabus,
  classes,
  difficultyOn,
  aiOn,
  draftQuestions,
  regenerateQuestion,
  backHref,
  initialPreview = false,
}: QuizBuilderProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [instructions, setInstructions] = useState(initial.instructions ?? '');
  const [classId, setClassId] = useState<string | null>(initial.classId);
  const [subjectId, setSubjectId] = useState<string | null>(
    initial.subjectId ?? syllabus.subjects[0]?.id ?? null,
  );
  const [chapterId, setChapterId] = useState<string | null>(
    initial.chapterId ??
      syllabus.subjects.find((s) => s.id === (initial.subjectId ?? syllabus.subjects[0]?.id))?.chapters[0]
        ?.id ??
      null,
  );
  const [topicIds, setTopicIds] = useState<string[]>(initial.topicIds);
  const [settings, setSettings] = useState<QuizSettings>(initial.settings);
  const [questions, setQuestions] = useState<DraftQuestion[]>(() => withKeys(initial.questions));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof previewAttempt> | null>(null);
  /** The intro card students see before Start (prototype `qz-preview`). */
  const [previewIntro, setPreviewIntro] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);

  const allTopics = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of syllabus.subjects)
      for (const c of s.chapters) for (const t of c.topics) m.set(t.id, t.name);
    return m;
  }, [syllabus]);
  const cls = classes.find((c) => c.id === classId) ?? null;
  const subject = syllabus.subjects.find((s) => s.id === subjectId) ?? null;
  const chapterIdEff = cls ? (cls.chapterId ?? chapterId) : chapterId;
  const chapter = syllabus.subjects.flatMap((s) => s.chapters).find((c) => c.id === chapterIdEff) ?? null;

  /** The class's topics first, then the rest of its chapter (prototype `ctTopicOptions`). */
  const topicOptions = useMemo(() => {
    const out: { id: string; name: string; inClass: boolean }[] = [];
    for (const id of cls?.topicIds ?? []) {
      const name = allTopics.get(id);
      if (name) out.push({ id, name, inClass: true });
    }
    for (const t of chapter?.topics ?? [])
      if (!out.some((o) => o.id === t.id)) out.push({ ...t, inClass: false });
    for (const id of topicIds) {
      const name = allTopics.get(id);
      if (name && !out.some((o) => o.id === id)) out.push({ id, name, inClass: false });
    }
    return out;
  }, [cls, chapter, allTopics, topicIds]);

  // ---------------------------------------------------------------- AI panel state
  const [aiSel, setAiSel] = useState<Record<string, boolean>>({});
  const [aiW, setAiW] = useState<Record<string, number>>({});
  const [aiCount, setAiCount] = useState(5);
  const [aiKinds, setAiKinds] = useState<Record<QuestionKindKey, boolean>>({
    single: true,
    multi: false,
    true_false: false,
    short: false,
    numeric: false,
    long: false,
  });
  const [aiDiff, setAiDiff] = useState<DifficultyChoice>('mixed');
  const aiIds = topicOptions
    .filter((o) => aiSel[o.id] ?? (topicIds.length ? topicIds.includes(o.id) : true))
    .map((o) => o.id);
  const weightOf = (id: string) => aiW[id] ?? 20;
  const aiTotal = aiIds.reduce((s, id) => s + weightOf(id), 0);

  const draft = useAction(draftQuestions ?? noopDraft, {
    silent: true,
    onError: (e) => toast.error("Couldn't draft questions", { description: e.message }),
  });
  const save = useAction(saveQuizAction, { silent: true });

  const problems = useMemo(() => {
    const out: Record<string, string> = {};
    questions.forEach((q) => {
      const p = questionProblem(toInput(q));
      if (p) out[q.key] = p;
    });
    return out;
  }, [questions]);

  // ---------------------------------------------------------------- question edits
  const update = (key: string, next: DraftQuestion) => {
    setQuestions((qs) => qs.map((q) => (q.key === key ? next : q)));
    setErrors((e) => {
      if (!e[key]) return e;
      const { [key]: _gone, ...rest } = e;
      return rest;
    });
  };
  const addQuestion = (kind: QuestionKindKey) => {
    const q = blankQuestion(kind, {
      topicId: topicIds[0] ?? null,
      difficulty: difficultyOn ? 'medium' : null,
    });
    setQuestions((qs) => [...qs, q]);
    requestAnimationFrame(() => {
      const el = document.getElementById(`qbq-${questions.length}`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.querySelector('textarea')?.focus();
    });
  };
  const move = (i: number, d: -1 | 1) =>
    setQuestions((qs) => {
      const j = i + d;
      if (j < 0 || j >= qs.length) return qs;
      const next = [...qs];
      const a = next[i];
      const b = next[j];
      if (!a || !b) return qs;
      next[i] = b;
      next[j] = a;
      return next;
    });

  const regenerate = async (q: DraftQuestion) => {
    if (!regenerateQuestion) return;
    setRegenerating(q.key);
    const res = await regenerateQuestion({
      classId,
      topicIds,
      kind: q.kind,
      prompt: q.prompt,
      topicId: q.topicId ?? null,
      difficulty: q.difficulty ?? null,
      instruction: 'regenerate',
    }).catch(() => null);
    setRegenerating(null);
    if (!res || !res.ok) {
      toast.error("Couldn't write a new question", {
        description: res && !res.ok ? res.error.message : undefined,
      });
      return;
    }
    update(q.key, {
      ...res.data,
      key: q.key,
      id: q.id,
      marks: q.marks,
      timeLimitSec: q.timeLimitSec,
      explanation: res.data.explanation ?? '',
    });
    toast.success(`Question ${questions.findIndex((x) => x.key === q.key) + 1} rewritten`);
  };

  const runAi = async () => {
    if (!aiIds.length) {
      toast.warning('Pick at least one topic for the AI');
      return;
    }
    const kinds = QUESTION_KINDS_ORDER.filter((k) => aiKinds[k]);
    const res = await draft.execute({
      classId,
      topicIds: aiIds,
      weights: Object.fromEntries(aiIds.map((id) => [id, weightOf(id)])),
      count: aiCount,
      kinds: kinds.length ? kinds : ['single'],
      difficulty: difficultyOn ? aiDiff : null,
      avoid: questions
        .map((q) => q.prompt)
        .filter(Boolean)
        .slice(0, 100),
    });
    if (!res.ok) return;
    const added = withKeys(res.data);
    setQuestions((qs) => [...qs, ...added]);
    setTopicIds((ids) => [...new Set([...ids, ...aiIds])]);
    if (!title.trim())
      setTitle(
        `Quiz · ${aiIds
          .map((id) => allTopics.get(id) ?? '')
          .filter(Boolean)
          .join(', ')}`.slice(0, 80),
      );
    const mix = mixText(mixOf(added));
    toast.success(
      `${added.length} questions added${difficultyOn && mix ? ` (${mix})` : ''}. Edit anything before saving.`,
    );
  };

  // ---------------------------------------------------------------- save
  const onSave = async (status: 'draft' | 'ready') => {
    setFormError(null);
    if (status === 'ready') {
      if (!questions.length) {
        toast.warning('Add at least one question');
        return;
      }
      if (Object.keys(problems).length) {
        setErrors(problems);
        const firstIdx = questions.findIndex((q) => problems[q.key]);
        const first = questions[firstIdx];
        toast.warning(`Question ${firstIdx + 1}: ${first ? problems[first.key] : ''}`);
        document.getElementById(`qbq-${firstIdx}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
    }
    const autoTitle =
      title.trim() ||
      `Quiz · ${
        topicIds
          .map((id) => allTopics.get(id) ?? '')
          .filter(Boolean)
          .join(', ') || new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      }`.slice(0, 120);
    const res = await save.execute({
      itemId: initial.itemId,
      title: autoTitle,
      instructions: instructions.trim() || null,
      classId,
      subjectId: cls ? (cls.subjectId ?? subjectId) : subjectId,
      chapterId: chapterIdEff,
      topicIds,
      status,
      settings,
      questions: questions.map(toInput),
    });
    if (!res.ok) {
      const fe = res.error.fieldErrors ?? {};
      const qErr: Record<string, string> = {};
      const other: string[] = [];
      for (const [k, v] of Object.entries(fe)) {
        const m = /^questions\.(\d+)/.exec(k);
        const msg = Array.isArray(v) ? v[0] : String(v);
        const q = m ? questions[Number(m[1])] : undefined;
        if (q && msg) qErr[q.key] = msg;
        else if (msg) other.push(msg);
      }
      setErrors(qErr);
      setFormError(other[0] ?? (Object.keys(qErr).length ? null : res.error.message));
      toast.error("Couldn't save the quiz", { description: other[0] ?? res.error.message });
      return;
    }
    toast.success(status === 'draft' ? 'Quiz saved as draft' : 'Quiz saved');
    router.push(`/teach/quizzes/${res.data.itemId}`);
    router.refresh();
  };

  const openPreview = () => {
    if (!questions.length) {
      toast.warning('Add a question to preview the quiz');
      return;
    }
    setPreviewIntro(true);
  };
  const startPreview = () => {
    setPreviewIntro(false);
    setPreview(previewAttempt(title, instructions.trim() || null, settings, questions, difficultyOn));
  };
  const autoPreviewed = useRef(false);
  useEffect(() => {
    if (!initialPreview || autoPreviewed.current || !questions.length) return;
    autoPreviewed.current = true;
    setPreviewIntro(true);
  }, [initialPreview, questions.length]);

  // ---------------------------------------------------------------- summary
  const totalMarks = questions.reduce((s, q) => s + (Number.isFinite(q.marks) ? q.marks : 0), 0);
  const kindCounts = QUESTION_KINDS_ORDER.map(
    (k) => [k, questions.filter((q) => q.kind === k).length] as const,
  ).filter(([, n]) => n > 0);
  const mix = mixOf(questions);
  const level = overallLevel(questions);
  const balanced = isBalanced(questions);
  const attention = Object.keys(problems).length;
  const perQ = settings.timerMode === 'question' || settings.timerMode === 'both';
  const setS = (patch: Partial<QuizSettings>) => setSettings((s) => ({ ...s, ...patch }));

  const classOptions = [
    { value: NONE, label: 'Not linked to a class' },
    ...classes.map((c) => ({ value: c.id, label: c.title })),
  ];

  return (
    <div className="grid gap-5">
      <Button asChild variant="ghost" size="sm" className="justify-self-start" iconLeft={<ArrowLeft />}>
        <Link href={backHref}>Back without saving</Link>
      </Button>

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{cls ? cls.title : 'Content library'}</Badge>
            {initial.status === 'draft' && initial.itemId ? <Badge tone="warning">Draft</Badge> : null}
          </div>
          <h1 className="text-h1 text-ink">{initial.itemId ? 'Edit quiz' : 'New quiz'}</h1>
        </div>
        <div className="flex flex-wrap gap-2 max-md:hidden">
          <Button iconLeft={<Play />} onClick={openPreview}>
            Preview as a student
          </Button>
          <Button iconLeft={<Save />} loading={save.isPending} onClick={() => void onSave('draft')}>
            Save as draft
          </Button>
          <Button
            variant="primary"
            iconLeft={<Check />}
            loading={save.isPending}
            onClick={() => void onSave('ready')}
          >
            Save quiz
          </Button>
        </div>
      </header>

      {initial.attemptCount > 0 ? (
        <Alert
          tone="info"
          title={`${initial.attemptCount} attempt${initial.attemptCount === 1 ? '' : 's'} already`}
        >
          Changes apply to new attempts. Scores already given stay as they are.
        </Alert>
      ) : null}
      {formError ? <Alert tone="danger">{formError}</Alert> : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-5">
          <Card>
            <CardHeader title="Details" titleAs="h2" />
            <CardBody className="grid gap-4">
              <Field label="Title" hint="Left empty, we name it after its topics.">
                <Input
                  value={title}
                  maxLength={200}
                  placeholder="e.g. Shortest paths check-in"
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
              <Field label="Instructions for students" optional>
                <Textarea
                  value={instructions}
                  minRows={2}
                  maxLength={2000}
                  placeholder="e.g. Closed book. Work it out on paper first."
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </Field>
              {classes.length ? (
                <Field label="Class" info="Linking a quiz to a class shows it on that class's Content tab.">
                  <Select
                    options={classOptions}
                    value={classId ?? NONE}
                    onValueChange={(v) => {
                      const next = v === NONE ? null : v;
                      setClassId(next);
                      const c = classes.find((x) => x.id === next);
                      if (c) {
                        if (c.subjectId) setSubjectId(c.subjectId);
                        if (c.chapterId) setChapterId(c.chapterId);
                        if (!topicIds.length) setTopicIds(c.topicIds);
                      }
                    }}
                  />
                </Field>
              ) : null}
              {!cls && syllabus.subjects.length ? (
                <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                  <Field label="Subject">
                    <Select
                      options={syllabus.subjects.map((s) => ({ value: s.id, label: s.name }))}
                      value={subjectId ?? undefined}
                      onValueChange={(v) => {
                        setSubjectId(v);
                        setChapterId(syllabus.subjects.find((s) => s.id === v)?.chapters[0]?.id ?? null);
                        setTopicIds([]);
                        setAiSel({});
                      }}
                    />
                  </Field>
                  <Field label="Chapter">
                    <Select
                      options={(subject?.chapters ?? []).map((c) => ({ value: c.id, label: c.name }))}
                      value={chapterId ?? undefined}
                      placeholder="Pick a chapter"
                      onValueChange={(v) => {
                        setChapterId(v);
                        setTopicIds([]);
                        setAiSel({});
                      }}
                    />
                  </Field>
                </div>
              ) : null}
              <div className="grid gap-2">
                <span className="text-small font-semibold text-ink-2">Topics this quiz covers</span>
                {topicOptions.length ? (
                  <div className="flex flex-wrap gap-2">
                    {topicOptions.map((o) => (
                      <Chip
                        key={o.id}
                        selected={topicIds.includes(o.id)}
                        onClick={() => {
                          const on = !topicIds.includes(o.id);
                          setTopicIds((ids) => (on ? [...ids, o.id] : ids.filter((x) => x !== o.id)));
                          setAiSel((s) => ({ ...s, [o.id]: on }));
                        }}
                      >
                        {o.name}
                      </Chip>
                    ))}
                  </div>
                ) : (
                  <p className="text-small text-ink-3">
                    No syllabus topics here yet. Add them in your syllabus to tag questions by topic.
                  </p>
                )}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Timer and attempts" titleAs="h2" />
            <CardBody className="grid gap-4">
              <fieldset className="grid gap-2">
                <legend className="mb-1 flex items-center gap-1 text-small font-semibold text-ink-2">
                  Timer
                  <InfoTip label="About the timer">
                    Whole quiz: one countdown, and answers are submitted automatically at zero. Per question:
                    each question has its own countdown and students can&apos;t go back. Both: per-question
                    countdowns inside a whole-quiz limit.
                  </InfoTip>
                </legend>
                <RadioGroup
                  orientation="horizontal"
                  options={TIMER_OPTIONS}
                  value={settings.timerMode}
                  onValueChange={(v) => setS({ timerMode: v as QuizSettings['timerMode'] })}
                />
              </fieldset>
              <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                {settings.timerMode === 'quiz' || settings.timerMode === 'both' ? (
                  <Field label="Time for the whole quiz" hint="Answers are submitted when it runs out.">
                    <NumberInput
                      value={settings.quizMinutes}
                      min={1}
                      max={600}
                      unit="min"
                      onValueChange={(v) => setS({ quizMinutes: Math.max(1, v ?? 10) })}
                    />
                  </Field>
                ) : null}
                {perQ ? (
                  <Field label="Default time per question" hint="Each question can override it.">
                    <NumberInput
                      value={settings.perQuestionSec}
                      min={5}
                      max={3600}
                      unit="s"
                      onValueChange={(v) => setS({ perQuestionSec: Math.max(5, v ?? 45) })}
                    />
                  </Field>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <Checkbox
                  label="Shuffle question order"
                  checked={settings.shuffleQuestions}
                  onCheckedChange={(v) => setS({ shuffleQuestions: v === true })}
                />
                <Checkbox
                  label="Shuffle answer options"
                  checked={settings.shuffleOptions}
                  onCheckedChange={(v) => setS({ shuffleOptions: v === true })}
                />
              </div>
              <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
                <Field
                  label="Attempts allowed"
                  info="How many times a student can take the quiz. Their best score is the one that counts."
                >
                  <Select
                    options={ATTEMPT_OPTIONS}
                    value={String(settings.attemptsAllowed)}
                    onValueChange={(v) => setS({ attemptsAllowed: Number(v) })}
                  />
                </Field>
                <Field
                  label="Show results"
                  info="When students see their score, the right answers and the explanations."
                >
                  <Select
                    options={RESULT_OPTIONS}
                    value={settings.showResults}
                    onValueChange={(v) => setS({ showResults: v as QuizSettings['showResults'] })}
                  />
                </Field>
                <Field
                  label="Pass mark"
                  optional
                  info="Students at or above this score see “Passed”. Leave empty for no pass mark."
                >
                  <NumberInput
                    value={settings.passMarkPct ?? null}
                    min={0}
                    max={100}
                    unit="%"
                    onValueChange={(v) => setS({ passMarkPct: v })}
                  />
                </Field>
              </div>
            </CardBody>
          </Card>

          <section className="grid gap-3" aria-labelledby="qb-questions">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="qb-questions" className="text-h2 text-ink">
                Questions{' '}
                <span className="font-sans text-body font-medium text-ink-3">· {questions.length}</span>
              </h2>
              {questions.length > 1 ? (
                <span className="text-small text-ink-3">Use the arrows to reorder</span>
              ) : null}
            </div>
            {questions.length === 0 ? (
              <Card variant="soft">
                <EmptyState
                  size="compact"
                  title="No questions yet"
                  description={
                    aiOn
                      ? 'Add one below, or let the AI draft some from your topics.'
                      : 'Add one below to get started.'
                  }
                />
              </Card>
            ) : null}
            {questions.map((q, i) => (
              <QuestionCard
                key={q.key}
                question={q}
                index={i}
                total={questions.length}
                error={errors[q.key] ?? null}
                perQuestionTimer={perQ}
                defaultSeconds={settings.perQuestionSec}
                difficultyOn={difficultyOn}
                aiOn={aiOn && !!regenerateQuestion}
                regenerating={regenerating === q.key}
                topicOptions={topicOptions}
                onChange={(next) => update(q.key, next)}
                onKind={(kind) => update(q.key, changeKind(q, kind))}
                onMove={(d) => move(i, d)}
                onDuplicate={() => {
                  setQuestions((qs) => [...qs.slice(0, i + 1), duplicate(q), ...qs.slice(i + 1)]);
                  toast.success('Question duplicated');
                }}
                onDelete={() => setQuestions((qs) => qs.filter((x) => x.key !== q.key))}
                onRegenerate={() => void regenerate(q)}
              />
            ))}
            <Card variant="soft" padding="sm" className="flex flex-wrap items-center gap-2">
              <span className="text-small text-ink-3">Add a question</span>
              {QUESTION_KINDS_ORDER.map((k) => (
                <Button key={k} size="sm" iconLeft={<Plus />} onClick={() => addQuestion(k)}>
                  {QUESTION_KIND_LABELS[k]}
                </Button>
              ))}
            </Card>
          </section>
        </div>

        <aside className="grid gap-5 lg:sticky lg:top-20" aria-label="Quiz summary and AI">
          {aiOn && draftQuestions ? (
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2">
                    <Sparkles aria-hidden className="size-4 text-accent-ink" /> Add questions with AI
                  </span>
                }
                description="Drafted from what was taught on these topics. Everything lands in the form for you to edit."
              />
              <CardBody className="grid gap-4">
                <div className="grid gap-2">
                  <span className="flex items-center gap-1 text-small font-semibold text-ink-2">
                    How much of each topic
                    <InfoTip label="About topic weightage">
                      Move a slider to give a topic more or fewer questions.
                    </InfoTip>
                  </span>
                  {topicOptions.length ? (
                    topicOptions.map((o) => {
                      const on = aiIds.includes(o.id);
                      const pct = on && aiTotal ? Math.round((weightOf(o.id) / aiTotal) * 100) : 0;
                      return (
                        <div key={o.id} className="grid gap-1">
                          <Checkbox
                            label={<span className="text-small">{o.name}</span>}
                            checked={on}
                            onCheckedChange={(v) => setAiSel((s) => ({ ...s, [o.id]: v === true }))}
                          />
                          <div className="flex items-center gap-2 pl-7">
                            <Slider
                              className="flex-1"
                              aria-label={`Weight for ${o.name}`}
                              min={0}
                              max={100}
                              step={5}
                              disabled={!on}
                              value={[weightOf(o.id)]}
                              onValueChange={(v) => setAiW((w) => ({ ...w, [o.id]: v[0] ?? 0 }))}
                            />
                            <span className="w-10 text-right font-mono text-caption tabular text-ink-2">
                              {pct}%
                            </span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-small text-ink-3">Pick a subject and chapter with topics first.</p>
                  )}
                </div>
                <Field label="How many">
                  <NumberInput
                    value={aiCount}
                    min={1}
                    max={30}
                    onValueChange={(v) => setAiCount(Math.min(30, Math.max(1, v ?? 1)))}
                  />
                </Field>
                <div className="grid gap-2">
                  <span className="text-small font-semibold text-ink-2">Question types</span>
                  <div className="flex flex-wrap gap-2">
                    {QUESTION_KINDS_ORDER.map((k) => (
                      <Chip
                        key={k}
                        selected={aiKinds[k]}
                        onClick={() =>
                          setAiKinds((cur) => {
                            const next = { ...cur, [k]: !cur[k] };
                            return Object.values(next).some(Boolean) ? next : { ...next, single: true };
                          })
                        }
                      >
                        {QUESTION_KIND_LABELS[k]}
                      </Chip>
                    ))}
                  </div>
                </div>
                <DifficultyField
                  enabled={difficultyOn}
                  allowMixed
                  size="sm"
                  label="Difficulty"
                  value={aiDiff}
                  onValueChange={setAiDiff}
                  hint={aiDiff === 'mixed' ? 'Mixed goes from easy to hard (about 30 / 40 / 30).' : undefined}
                />
                <p className="text-small text-ink-3" aria-live="polite">
                  {aiIds.length
                    ? distribute(aiCount, aiIds, Object.fromEntries(aiIds.map((id) => [id, weightOf(id)])))
                        .filter((x) => x.n > 0)
                        .map((x) => `${allTopics.get(x.id) ?? 'Topic'} ${x.n}`)
                        .join(' · ')
                    : 'Pick at least one topic.'}
                </p>
                <Button
                  variant="primary"
                  iconLeft={<Sparkles />}
                  loading={draft.isPending}
                  loadingText="Drafting…"
                  onClick={() => void runAi()}
                >
                  Add questions
                </Button>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Summary" />
            <CardBody className="grid gap-2 text-small">
              <SummaryRow label="Questions" value={String(questions.length)} />
              <SummaryRow label="Total marks" value={String(totalMarks)} />
              <SummaryRow
                label="Time"
                value={
                  questions.length
                    ? timeLabel(
                        settings,
                        questions.map((q) => ({ timeLimitSec: q.timeLimitSec ?? null })),
                      )
                    : '—'
                }
              />
              {kindCounts.length ? (
                <p className="text-ink-3">
                  {kindCounts.map(([k, n]) => `${n} ${QUESTION_KIND_LABELS[k].toLowerCase()}`).join(' · ')}
                </p>
              ) : null}
              {difficultyOn && questions.length ? (
                <div className="grid gap-2 border-t border-line pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-2">Overall difficulty</span>
                    {level ? <DifficultyBadge level={level} /> : <span className="font-semibold">—</span>}
                  </div>
                  <DifficultyMix easy={mix.easy} medium={mix.medium} hard={mix.hard} />
                  {mix.none ? <span className="text-ink-3">{mix.none} not set</span> : null}
                  {questions.length >= 3 && !balanced ? (
                    <Button
                      size="sm"
                      className="justify-self-start"
                      onClick={() => {
                        const levels = balanceLevels(questions);
                        const next = questions.map((q, i) => ({
                          ...q,
                          difficulty: levels[i] ?? q.difficulty,
                        }));
                        setQuestions(next);
                        toast.success(`Difficulty balanced: ${mixText(mixOf(next))}`);
                      }}
                    >
                      Balance difficulty
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {attention ? (
                <p className="font-medium text-warning">
                  {attention} question{attention > 1 ? 's need' : ' needs'} attention before you can save.
                </p>
              ) : questions.length ? (
                <p className="flex items-center gap-1 font-medium text-success">
                  <Check aria-hidden className="size-4" /> Ready to save
                </p>
              ) : null}
            </CardBody>
          </Card>
        </aside>
      </div>

      {/* mr-16 keeps the bar clear of the Assistant button that floats bottom-right on phones. */}
      <div className="sticky bottom-[calc(var(--mob-bottom)+8px)] z-(--z-sticky) mr-16 flex flex-wrap justify-end gap-2 rounded-md border border-line bg-surface p-2 shadow-md md:hidden">
        <Button size="sm" iconLeft={<Play />} onClick={openPreview}>
          Preview
        </Button>
        <Button size="sm" loading={save.isPending} onClick={() => void onSave('draft')}>
          Save as draft
        </Button>
        <Button size="sm" variant="primary" loading={save.isPending} onClick={() => void onSave('ready')}>
          Save quiz
        </Button>
      </div>

      <Dialog open={previewIntro} onOpenChange={setPreviewIntro}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Preview · {title.trim() || 'Untitled quiz'}</DialogTitle>
            <DialogDescription>This is what students see. Answers aren’t saved.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            {instructions.trim() ? (
              <p className="text-body whitespace-pre-wrap text-ink-2">{instructions.trim()}</p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="neutral">
                {questions.length} question{questions.length === 1 ? '' : 's'}
              </Badge>
              <Badge tone="neutral">
                {totalMarks} mark{totalMarks === 1 ? '' : 's'}
              </Badge>
              <Badge tone="neutral">
                {timeLabel(
                  settings,
                  questions.map((q) => ({ timeLimitSec: q.timeLimitSec ?? null })),
                )}
              </Badge>
              <Badge tone="neutral">
                {settings.attemptsAllowed === 0
                  ? 'Unlimited attempts'
                  : `${settings.attemptsAllowed} attempt${settings.attemptsAllowed === 1 ? '' : 's'}`}
              </Badge>
              {difficultyOn && level ? (
                <>
                  <span className="inline-flex items-center gap-1 text-small text-ink-2">
                    Overall <DifficultyBadge level={level} />
                  </span>
                  <Badge tone="neutral">{mixText(mix)}</Badge>
                </>
              ) : null}
            </div>
            {settings.timerMode !== 'none' ? (
              <Alert tone="warning">
                {settings.timerMode === 'question'
                  ? 'Each question has its own timer. When it runs out, the quiz moves on and that answer is locked.'
                  : `The ${settings.quizMinutes}-minute timer starts when you press Start and keeps running if you leave this page. When it reaches zero, your answers are submitted automatically.`}
              </Alert>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => setPreviewIntro(false)}>Close</Button>
            <Button variant="primary" iconLeft={<Play />} onClick={startPreview}>
              Start
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent size="xl" className="max-h-[92dvh] overflow-y-auto">
          <DialogTitle className="sr-only">Preview as a student</DialogTitle>
          {preview ? (
            <QuizRunner
              mode="preview"
              view={preview.view}
              previewKey={preview.key}
              onExit={() => setPreview(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-2">{label}</span>
      <span className="font-semibold text-ink tabular">{value}</span>
    </div>
  );
}

async function noopDraft(): Promise<ActionResult<QuestionData[]>> {
  return { ok: true, data: [] };
}
