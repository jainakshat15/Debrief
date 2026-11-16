import NextLink from 'next/link';
import { Award, Check, ClipboardList, ListChecks } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { formatDateTime, formatRelative } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { dueWork, portalOwners, type DueItem } from '../server/home';
import { TodoCheck } from './todo-check';

/**
 * "Due next": the single block for work on the student home — assignments not handed in yet (or sent back for a
 * redo), quizzes not taken yet (or in progress) and class to-dos with a due date not ticked off yet, soonest first.
 * Assignments only from teachers with `assignments` (+ portal) on, quizzes only from teachers with `quizzes`
 * (+ portal) on, to-dos only from teachers with `summaries` (+ portal) on; hidden when no teacher has any of them.
 */
export default async function DueNext(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  const [asg, quiz, todos] = await Promise.all([
    portalOwners(ctx, 'assignments'),
    portalOwners(ctx, 'quizzes'),
    portalOwners(ctx, 'summaries'),
  ]);
  if (asg.length === 0 && quiz.length === 0 && todos.length === 0) return null;
  const items = await dueWork(ctx);
  const now = new Date();
  const dueBadge = (d: DueItem) =>
    d.dueAt ? (
      <Badge tone={d.overdue ? 'danger' : 'info'} title={formatDateTime(d.dueAt, { timeZone: ctx.timeZone })}>
        {d.overdue ? `Overdue · ${formatRelative(d.dueAt, now)}` : `Due ${formatRelative(d.dueAt, now)}`}
      </Badge>
    ) : (
      <Badge tone="neutral">No deadline</Badge>
    );
  return (
    <Card data-widget="student_portal.due-next">
      <CardHeader
        title="Due next"
        info="Work your teachers shared with you that you haven't handed in yet, and class to-dos with a due date you haven't ticked off, soonest deadline first."
      />
      {items.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<Check />}
          title="You're all caught up."
          description="New assignments, quizzes and class to-dos from your teachers show up here with their deadlines."
        />
      ) : (
        <List>
          {items.slice(0, 8).map((d) =>
            d.kind === 'todo' ? (
              <ListItem
                key={`todo-${d.id}`}
                data-due="todo"
                leading={
                  <span className="grid size-8.5 place-items-center">
                    <TodoCheck id={d.id} text={d.title} done={false} boxOnly />
                  </span>
                }
                title={
                  <NextLink href={d.href} className="hover:underline">
                    {d.title}
                  </NextLink>
                }
                description={['To-do', d.classTitle, d.teacherName].filter(Boolean).join(' · ')}
                trailing={dueBadge(d)}
              />
            ) : (
              <ListItem
                key={`${d.kind}-${d.id}`}
                href={d.href}
                leading={
                  <span aria-hidden className="grid size-8.5 place-items-center rounded-sm bg-surface-2 text-ink-2">
                    {d.kind === 'quiz' ? <ListChecks className="size-4" /> : <ClipboardList className="size-4" />}
                  </span>
                }
                title={d.title}
                description={[d.kind === 'quiz' ? 'Quiz' : 'Assignment', d.classTitle, d.teacherName]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={
                  <>
                    {d.note === 'redo' && <Badge tone="warning">Redo requested</Badge>}
                    {d.note === 'in_progress' && <Badge tone="warning">In progress</Badge>}
                    {dueBadge(d)}
                    {d.marks !== null && (
                      <Badge tone="neutral" icon={<Award aria-hidden />}>
                        {d.marks} marks
                      </Badge>
                    )}
                  </>
                }
              />
            ),
          )}
        </List>
      )}
    </Card>
  );
}
