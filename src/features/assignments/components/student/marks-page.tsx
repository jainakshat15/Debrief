import 'server-only';
import { Page, PageHeader } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { listStudentWork, studentMarks } from '../../server/student';
import { studentPage } from '../page-guard';
import { MarksTable, type MarksRow } from './marks-table';
import { formatScore, statusView } from './work-view';

/** /learn/marks — every assignment (a dash until it's marked) and every marked quiz, with the running total. */
export async function StudentMarksPage() {
  return studentPage('/learn/marks', async (ctx) => {
    const now = new Date();
    const [work, ledger] = await Promise.all([listStudentWork(ctx, now), studentMarks(ctx)]);
    const rows: MarksRow[] = [];
    let earned = 0;
    let possible = 0;
    for (const { assignment: a, submission: s, state, classTitle } of work) {
      const graded = state === 'graded' && s?.score !== null && s?.score !== undefined;
      const score = graded ? (s?.score ?? 0) : null;
      if (score !== null) {
        earned += score;
        possible += a.marks;
      }
      const due = s?.extendedDueAt ?? a.dueAt;
      rows.push({
        id: `a-${a.id}`,
        title: a.title,
        from: classTitle ? `Assignment · ${classTitle}` : 'Assignment',
        deadline: due ? formatDateTime(due, { timeZone: ctx.timeZone }) : null,
        deadlineSort: due?.getTime() ?? 0,
        status: statusView(state, score, a.marks),
        marks: `${score !== null ? formatScore(score) : '—'} / ${a.marks}`,
        href: `/learn/assignments/${a.id}`,
      });
    }
    for (const g of ledger) {
      if (g.source !== 'quiz') continue;
      earned += g.score;
      possible += g.maxScore;
      rows.push({
        id: `q-${g.id}`,
        title: g.title,
        from: 'Quiz',
        deadline: null,
        deadlineSort: g.gradedAt.getTime(),
        status: { label: 'Marked', tone: 'success', hint: 'Quizzes mark themselves when you submit.' },
        marks: `${formatScore(g.score)} / ${formatScore(g.maxScore)}`,
        href: null,
      });
    }
    rows.sort((x, y) => y.deadlineSort - x.deadlineSort);
    const pct = possible > 0 ? Math.round((earned / possible) * 100) : null;
    return (
      <Page>
        <PageHeader
          title="My marks"
          info="Only work your teacher has marked counts towards your total. Work still waiting for a mark shows a dash."
          description={
            possible > 0
              ? `${formatScore(earned)} of ${formatScore(possible)} marks on graded work (${pct}%).`
              : 'Nothing has been marked yet.'
          }
        />
        <MarksTable rows={rows} />
      </Page>
    );
  });
}
