import { Award } from 'lucide-react';
import {
  AvatarGroup,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Link,
  List,
  ListItem,
} from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { plural, shortAgo } from './components/format';
import { gradingQueue, type GradingQueueItem } from './server/grading';

/** Dashboard panel "Work to grade": up to six pieces of work, oldest first, grouped per assignment or quiz. */
export default async function GradingQueuePanel({ orgId, teacherId }: DashboardWidgetProps) {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== orgId || ctx.userId !== teacherId || !isEnabled(ctx, 'assignments')) return null;
  const queue = await gradingQueue(ctx);
  const groups = new Map<string, { title: string; kind: GradingQueueItem['kind']; items: GradingQueueItem[] }>();
  for (const q of queue) {
    const key = q.kind === 'submission' ? `a:${q.assignmentId}` : `q:${q.title}`;
    const g = groups.get(key) ?? { title: q.title, kind: q.kind, items: [] };
    g.items.push(q);
    groups.set(key, g);
  }
  const rows = [...groups.values()].slice(0, 6);
  return (
    <Card id="dash-grade">
      <CardHeader
        title="Work to grade"
        description="Oldest first. Students see grades as soon as you save them."
        actions={queue.length ? <Badge tone="warning">{plural(queue.length, 'submission')}</Badge> : undefined}
      />
      {rows.length === 0 ? (
        <EmptyState size="compact" icon={<Award aria-hidden />} title="No submissions waiting." />
      ) : (
        <List>
          {rows.map((g) => {
            const first = g.items[0];
            return (
              <ListItem
                key={`${g.kind}-${first?.id}`}
                leading={<AvatarGroup people={g.items.map((i) => ({ name: i.studentName }))} max={3} size="xs" />}
                title={g.title}
                description={`${g.kind === 'quiz' ? 'Quiz' : 'Assignment'} · ${g.items.length} waiting · oldest ${shortAgo(first?.submittedAt)}`}
                trailing={
                  first ? (
                    <Button asChild size="sm" variant="primary">
                      <Link href={first.href} variant="plain">
                        Grade now
                      </Link>
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </List>
      )}
    </Card>
  );
}
