import { MessageCircleQuestion } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, Link, List, ListItem } from '@/components/ui';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { openQuestionCount } from './server/service';

/** Dashboard panel: student questions waiting for the teacher's reply (feeds "Waiting for your reply"). */
export default async function OpenQuestions({ orgId, teacherId }: DashboardWidgetProps) {
  if (!(await isFeatureEnabledFor({ teacherId, orgId }, 'class_qa'))) return null;
  const rows = await openQuestionCount({ orgId, teacherId });
  return (
    <Card>
      <CardHeader
        title="Questions on recordings"
        description={rows.length ? `${rows.length} waiting for your reply` : 'Nothing waiting'}
        info="Questions students asked about a moment of a class recording."
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link href="/teach/questions" variant="plain">
              Open questions
            </Link>
          </Button>
        }
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState size="compact" icon={<MessageCircleQuestion />} title="All caught up" description="New questions about your recordings show up here." />
        ) : (
          <List>
            {rows.slice(0, 5).map((q) => (
              <ListItem key={q.id} title={q.text.length > 90 ? `${q.text.slice(0, 89)}…` : q.text} description={q.classTitle} href={`/teach/questions?q=${q.id}`} />
            ))}
          </List>
        )}
      </CardBody>
    </Card>
  );
}
