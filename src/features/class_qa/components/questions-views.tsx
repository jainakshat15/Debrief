import 'server-only';
import { MessageCircleQuestion } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, Link, Page, PageHeader, cn } from '@/components/ui';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { FeatureOff, tabErrorState } from '@/features/recording/ui';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { teacherContextForTab } from '@/features/summaries';
import { isEnabled } from '@/lib/features/engine';
import { myQuestions, questionInbox, questionsForStudentClass, questionsForTeacherClass } from '../server/service';
import { QuestionCard } from './question-card';
import { StudentAsk } from './student-ask';

async function load<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

function nowMs(): number {
  return Date.now();
}

/** Teacher class tab "Questions". */
export async function TeacherQuestionsTab({ classId, orgId }: { classId: string; orgId?: string }) {
  const ctx = await teacherContextForTab(orgId);
  if (!isEnabled(ctx, 'class_qa')) return <FeatureOff feature="Questions on the recording" audience="teacher" />;
  const res = await load(() => questionsForTeacherClass(ctx, classId));
  if (!res.ok) return tabErrorState(res.error, 'Questions on the recording', 'teacher');
  const { questions } = res.data;
  const now = nowMs();
  const open = questions.filter((q) => q.status === 'open');
  if (questions.length === 0) {
    return (
      <EmptyState
        icon={<MessageCircleQuestion />}
        title="No questions yet"
        description="Once you share the summary, students can ask about any moment of the recording. Their questions appear here."
      />
    );
  }
  return (
    <div className="grid gap-3">
      <p className="text-small text-ink-2">
        {open.length ? `${open.length} waiting for your reply.` : 'All questions answered.'} Answers notify the student; share good ones with the whole class.
      </p>
      {[...open, ...questions.filter((q) => q.status !== 'open')].map((q) => (
        <QuestionCard key={q.id} q={q} teacher showClass={false} now={now} />
      ))}
    </div>
  );
}

/** Student class tab "Questions": their questions and answered public ones; ask a new one. */
export async function StudentQuestionsTab({ classId }: { classId: string }) {
  const res = await load(async () => {
    const ctx = await getStudentContext();
    return questionsForStudentClass(ctx, classId);
  });
  if (!res.ok) return tabErrorState(res.error, 'Questions', 'student');
  const { cls, questions } = res.data;
  const now = nowMs();
  const canAsk = cls.status === 'ready' && cls.sections?.qa !== false;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid gap-3">
        {questions.length === 0 ? (
          <EmptyState icon={<MessageCircleQuestion />} title="No questions yet" description="Ask about anything in this class. Your teacher answers here." />
        ) : (
          questions.map((q) => <QuestionCard key={q.id} q={q} teacher={false} showClass={false} now={now} />)
        )}
      </div>
      <div className="grid gap-4">
        {canAsk ? (
          <StudentAsk classId={cls.id} />
        ) : (
          <Card variant="soft">
            <CardBody>
              <p className="text-small text-ink-2">You can ask questions once your teacher shares this class.</p>
            </CardBody>
          </Card>
        )}
        <Card variant="soft">
          <CardHeader title="Ask about a moment" titleAs="h4" />
          <CardBody>
            <p className="text-small text-ink-2">
              On the Summary tab, pause the recording and press <b>Ask about 12:34</b>. Your question links to that exact point so your teacher can see what you mean.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

const FILTERS = [
  { id: 'open', label: 'Waiting for your reply' },
  { id: 'answered', label: 'Answered' },
  { id: 'all', label: 'All' },
] as const;

/** /teach/questions — every student question on the teacher's classes in this workspace. */
export async function TeacherQuestionsInbox({ filter, focus }: { filter: 'open' | 'answered' | 'all'; focus: string | null }) {
  const ctx = await getTeacherContext();
  if (!isEnabled(ctx, 'class_qa')) {
    return (
      <Page>
        <FeatureOff feature="Questions on the recording" audience="teacher" />
      </Page>
    );
  }
  const questions = await questionInbox(ctx, filter);
  const now = nowMs();
  return (
    <Page>
      <PageHeader
        title="Questions"
        description="Students’ questions about moments in your recorded classes. Answer them here; good answers can be shared with the whole class."
      />
      <nav aria-label="Filter questions" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button key={f.id} asChild size="sm" variant={filter === f.id ? 'primary' : 'secondary'}>
            <Link href={f.id === 'open' ? '/teach/questions' : `/teach/questions?filter=${f.id}`} variant="plain" aria-current={filter === f.id ? 'page' : undefined}>
              {f.label}
            </Link>
          </Button>
        ))}
      </nav>
      {questions.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion />}
          title={filter === 'open' ? 'Nothing waiting for your reply' : 'No questions here'}
          description={filter === 'open' ? 'When students ask about a moment in a recording, it shows up here.' : undefined}
        />
      ) : (
        <div className={cn('grid gap-3')}>
          {questions.map((q) => (
            <QuestionCard key={q.id} q={q} teacher showClass now={now} highlighted={q.id === focus} />
          ))}
        </div>
      )}
    </Page>
  );
}

/** /learn/questions — the student's own questions across classes. */
export async function StudentQuestionsPage() {
  const ctx = await getStudentContext();
  if (!ctx.features.has('class_qa')) {
    return (
      <Page>
        <FeatureOff feature="Questions" audience="student" />
      </Page>
    );
  }
  const questions = await myQuestions(ctx);
  const now = nowMs();
  return (
    <Page>
      <PageHeader title="My questions" description="Questions you asked about your classes, and your teachers’ answers." />
      {questions.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion />}
          title="No questions yet"
          description="Open a class summary and press “Ask about this moment” to ask your teacher."
        />
      ) : (
        <div className="grid gap-3">
          {questions.map((q) => (
            <QuestionCard key={q.id} q={q} teacher={false} showClass now={now} />
          ))}
        </div>
      )}
    </Page>
  );
}
