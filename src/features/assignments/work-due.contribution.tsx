import 'server-only';
import { CircleCheck, FileText } from 'lucide-react';
import { Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { isAppError } from '@/lib/errors';
import { isEnabled } from '@/lib/features';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { WorkChips } from './components/student/work-chips';
import { dueView, isDone, marksView } from './components/student/work-view';
import { listStudentWork } from './server/student';

/** Student home: "Due next" — assignments not handed in yet, soonest deadline first. */
export default async function WorkDueWidget({ userId }: StudentHomeWidgetProps) {
  let ctx;
  try {
    ctx = await getStudentContext();
  } catch (error) {
    if (isAppError(error)) return null;
    throw error;
  }
  if (ctx.userId !== userId || !isEnabled(ctx, 'assignments')) return null;
  const now = new Date();
  const items = (await listStudentWork(ctx, now)).filter((i) => !isDone(i.state)).slice(0, 6);
  return (
    <Card>
      <CardHeader title="Due next" description="Assignments you haven’t handed in yet, soonest first." />
      {items.length === 0 ? (
        <EmptyState size="compact" icon={<CircleCheck aria-hidden />} title="You're all caught up." />
      ) : (
        <List aria-label="Due next">
          {items.map(({ assignment: a, submission, state, classTitle }) => (
            <ListItem
              key={a.id}
              href={`/learn/assignments/${a.id}`}
              leading={<FileText aria-hidden className="size-5 text-ink-3" />}
              title={a.title}
              description={classTitle ? `Assignment · ${classTitle}` : 'Assignment'}
              trailing={
                <WorkChips
                  difficulty={null}
                  due={dueView(submission?.extendedDueAt ?? a.dueAt, isDone(state), now, ctx.timeZone)}
                  marks={marksView(a.marks, null)}
                />
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
