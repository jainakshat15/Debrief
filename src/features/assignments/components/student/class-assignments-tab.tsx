import 'server-only';
import { FileText } from 'lucide-react';
import { Card, EmptyState, List, ListItem, Section } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { listStudentWork } from '../../server/student';
import { WorkChips } from './work-chips';
import { dueView, isDone, marksView, statusView } from './work-view';

/**
 * Class page "Assignments" tab (student, prototype `participant.html#tasks`): the assignments set for this class, with
 * the student's status, deadline (their extension if they have one) and marks. Each row opens the assignment page,
 * where they read the brief and hand in their work.
 */
export async function StudentClassAssignmentsTab({ classId, orgId }: { classId: string; orgId: string }) {
  const ctx = await getStudentContext();
  const now = new Date();
  const items = (await listStudentWork(ctx, now)).filter(
    (w) =>
      w.assignment.classId === classId && w.assignment.orgId === orgId && w.assignment.status !== 'draft',
  );
  return (
    <Section
      title="Assignments"
      description="Work your teacher set for this class. Open one to read the brief and hand in your work."
    >
      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileText aria-hidden />}
            title="No assignments for this class"
            description="When your teacher sets work for this class, it shows up here with its deadline and marks."
          />
        </Card>
      ) : (
        <List variant="card" aria-label="Assignments for this class">
          {items.map(({ assignment: a, submission, state, teacherName }) => {
            const score = state === 'graded' ? (submission?.score ?? null) : null;
            return (
              <ListItem
                key={a.id}
                href={`/learn/assignments/${a.id}`}
                leading={<FileText aria-hidden className="size-5 text-ink-3" />}
                title={a.title}
                description={`Assignment · ${teacherName}`}
                trailing={
                  <WorkChips
                    status={statusView(state, score, a.marks)}
                    difficulty={a.difficulty}
                    due={dueView(submission?.extendedDueAt ?? a.dueAt, isDone(state), now, ctx.timeZone)}
                    marks={marksView(a.marks, null)}
                  />
                }
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}
