import { Award, Check, ClipboardList, ListChecks } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { formatDateTime, formatRelative } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { dueWork, portalOwners } from '../server/home';

/**
 * "Due next": the single block for work on the student home — assignments not handed in yet (or sent back for a
 * redo) and quizzes not taken yet (or in progress), soonest first. Assignments only from teachers with `assignments`
 * (+ portal) on, quizzes only from teachers with `quizzes` (+ portal) on; hidden when no teacher has either on.
 */
export default async function DueNext(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  const [asg, quiz] = await Promise.all([portalOwners(ctx, 'assignments'), portalOwners(ctx, 'quizzes')]);
  if (asg.length === 0 && quiz.length === 0) return null;
  const items = await dueWork(ctx);
  const now = new Date();
  return (
    <Card data-widget="student_portal.due-next">
      <CardHeader
        title="Due next"
        info="Work your teachers shared with you that you haven't handed in yet, with the soonest deadline first."
      />
      {items.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<Check />}
          title="You're all caught up."
          description="New assignments and quizzes from your teachers show up here with their deadlines."
        />
      ) : (
        <List>
          {items.slice(0, 8).map((d) => (
            <ListItem
              key={`${d.kind}-${d.id}`}
              href={d.href}
              leading={
                <span aria-hidden className="grid size-8.5 place-items-center rounded-sm bg-surface-2 text-ink-2">
                  {d.kind === 'quiz' ? <ListChecks className="size-4" /> : <ClipboardList className="size-4" />}
                </span>
              }
              title={d.title}
              description={[d.kind === 'quiz' ? 'Quiz' : 'Assignment', d.classTitle, d.teacherName].filter(Boolean).join(' · ')}
              trailing={
                <>
                  {d.note === 'redo' && <Badge tone="warning">Redo requested</Badge>}
                  {d.note === 'in_progress' && <Badge tone="warning">In progress</Badge>}
                  {d.dueAt ? (
                    <Badge tone={d.overdue ? 'danger' : 'info'} title={formatDateTime(d.dueAt, { timeZone: ctx.timeZone })}>
                      {d.overdue ? `Overdue · ${formatRelative(d.dueAt, now)}` : `Due ${formatRelative(d.dueAt, now)}`}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">No deadline</Badge>
                  )}
                  {d.marks !== null && (
                    <Badge tone="neutral" icon={<Award aria-hidden />}>
                      {d.marks} marks
                    </Badge>
                  )}
                </>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
