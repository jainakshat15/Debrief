import { FileText } from 'lucide-react';
import { Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { latestSummaries, portalOwners } from '../server/home';

/** "Latest summaries": the newest class summaries teachers shared. Hidden when no teacher has summaries on. */
export default async function LatestSummaries(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  if ((await portalOwners(ctx, 'summaries')).length === 0) return null;
  const list = await latestSummaries(ctx);
  return (
    <Card data-widget="student_portal.latest-summaries">
      <CardHeader title="Latest summaries" info="What was covered in your recent classes, written after each class and checked by your teacher." />
      {list.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<FileText />}
          title="No summaries yet"
          description="After a recorded class, your teacher shares a summary of the topics. It shows up here."
        />
      ) : (
        <List>
          {list.map((s) => (
            <ListItem
              key={s.classId}
              href={`/learn/classes/${s.classId}`}
              title={s.title}
              description={s.tldr ?? 'Summary ready'}
              meta={`${formatDate(s.at, { timeZone: ctx.timeZone })} · ${s.teacherName}`}
            />
          ))}
        </List>
      )}
    </Card>
  );
}
