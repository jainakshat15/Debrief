import { Mail, Users } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, List, ListItem } from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import type { StudentHomeWidgetProps } from '@/lib/features/types';
import { myBatches } from '../server/home';
import { LeaveBatchButton } from './leave-batch-button';

/** Batches with their teachers across every workspace the student belongs to (always shown). */
export default async function YourBatches(_props: StudentHomeWidgetProps) {
  const ctx = await getStudentContext();
  const list = await myBatches(ctx);
  const multi = new Set(list.map((b) => b.orgId)).size > 1;
  return (
    <Card className="md:col-span-2" data-widget="student_portal.your-batches">
      <CardHeader
        title="Your batches"
        info="The groups your teachers put you in, in every school or teacher's workspace you joined. Classes and work are shared with a whole batch at once."
      />
      {list.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<Users />}
          title="You aren't in a batch yet"
          description="Join with the link or code your teacher sent you."
        />
      ) : (
        <List>
          {list.map((b) => (
            <ListItem
              key={b.batchId}
              leading={
                <span aria-hidden className="grid size-8.5 place-items-center rounded-full bg-accent-soft text-accent-ink">
                  <Users className="size-4" />
                </span>
              }
              title={b.name}
              description={`${b.teachers.length ? b.teachers.join(', ') : 'No teacher yet'}${multi ? ` · ${b.orgName}` : ''}`}
              trailing={
                <>
                  {b.emailOnly && (
                    <Badge tone="neutral" icon={<Mail aria-hidden />} title="Your teacher shares things with this batch by email.">
                      By email
                    </Badge>
                  )}
                  <LeaveBatchButton batchId={b.batchId} name={b.name} />
                </>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
