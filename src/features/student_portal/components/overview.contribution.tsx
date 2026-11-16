import { Award, ClipboardList, Users } from 'lucide-react';
import { Chip, ProgressBar, Stat, StatGrid } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { dueWork, marksSoFar, myBatches, portalOwners } from '../server/home';

/**
 * Top row of the student home: To do, Marks so far, Your batches. "To do" and "Marks" only appear when at least
 * one of the student's teachers has assignments or quizzes on (with the portal).
 */
export default async function StudentOverview(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  const [asg, quiz, todoOwners] = await Promise.all([
    portalOwners(ctx, 'assignments'),
    portalOwners(ctx, 'quizzes'),
    portalOwners(ctx, 'summaries'),
  ]);
  const work = asg.length > 0 || quiz.length > 0;
  const toDo = work || todoOwners.length > 0;
  const [due, marks, batches] = await Promise.all([
    toDo ? dueWork(ctx) : Promise.resolve([]),
    work ? marksSoFar(ctx) : Promise.resolve(null),
    myBatches(ctx),
  ]);
  const overdue = due.filter((d) => d.overdue).length;
  return (
    <div className="md:col-span-2" data-widget="student_portal.overview">
      <StatGrid>
        {toDo && (
          <Stat
            label="To do"
            value={due.length}
            hint={overdue ? `${overdue} overdue` : 'none overdue'}
            tone={overdue ? 'danger' : due.length ? 'warning' : 'success'}
            icon={<ClipboardList aria-hidden />}
            info="Assignments and quizzes your teachers shared that you haven't handed in yet, and class to-dos with a due date you haven't ticked off."
          />
        )}
        {work && marks && (
          <Stat
            label="Marks so far"
            value={marks.earned}
            unit={`/ ${marks.possible}`}
            icon={<Award aria-hidden />}
            info="Marks you've earned out of the marks available on work that's been marked. Work still waiting for a mark isn't counted yet."
            href={asg.length > 0 ? '/learn/marks' : undefined}
            footer={
              marks.possible > 0 ? (
                <ProgressBar label="Marks so far" hideLabel value={marks.earned} max={marks.possible} size="sm" />
              ) : undefined
            }
            hint={
              marks.possible > 0
                ? `${Math.round((marks.earned / marks.possible) * 100)}% of the marks available`
                : 'Nothing marked yet'
            }
          />
        )}
        <Stat
          label="Your batches"
          value={batches.length}
          icon={<Users aria-hidden />}
          info="The groups your teachers put you in. Classes and work are shared with a whole batch at once."
          hint={
            <span className="flex flex-wrap gap-1">
              {batches.slice(0, 4).map((b) => (
                <Chip key={b.batchId} tone="accent">
                  {b.name}
                </Chip>
              ))}
            </span>
          }
        />
      </StatGrid>
    </div>
  );
}
