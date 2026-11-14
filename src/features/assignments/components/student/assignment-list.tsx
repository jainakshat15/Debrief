import 'server-only';
import { FileText } from 'lucide-react';
import { EmptyState, List, ListItem, Page, PageHeader } from '@/components/ui';
import { listStudentWork } from '../../server/student';
import { studentPage } from '../page-guard';
import { WorkChips } from './work-chips';
import { dueView, isDone, marksView, statusView } from './work-view';

/** /learn/assignments — every assignment the student's teachers set, soonest deadline first. */
export async function StudentAssignmentList() {
  return studentPage('/learn/assignments', async (ctx) => {
    const now = new Date();
    const items = await listStudentWork(ctx, now);
    return (
      <Page>
        <PageHeader title="Assignments" description="Work your teachers set. Type your answer, upload files, or both." />
        {items.length === 0 ? (
          <EmptyState
            icon={<FileText aria-hidden />}
            title="No assignments yet."
            description="When a teacher sets work for your batch, it shows up here with its deadline and marks."
          />
        ) : (
          <List variant="card" aria-label="Assignments">
            {items.map(({ assignment: a, submission, state, teacherName, classTitle }) => {
              const score = state === 'graded' ? (submission?.score ?? null) : null;
              return (
                <ListItem
                  key={a.id}
                  href={`/learn/assignments/${a.id}`}
                  leading={<FileText aria-hidden className="size-5 text-ink-3" />}
                  title={a.title}
                  description={['Assignment', classTitle, teacherName].filter(Boolean).join(' · ')}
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
      </Page>
    );
  });
}
