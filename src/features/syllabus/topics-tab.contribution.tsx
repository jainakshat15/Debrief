import { CheckCircle2, Circle } from 'lucide-react';
import { Card, CardBody, CardHeader, EmptyState } from '@/components/ui';
import type { ClassTabProps } from '@/lib/features/types';
import { classTopicOutline } from './server/service';

/**
 * "Topics" class tab (teacher and student): the class's chapter with its topics, the planned ones marked. The class
 * page has already checked access to the class; queries stay scoped by `orgId`.
 */
export default async function TopicsTab({ classId, orgId, audience }: ClassTabProps) {
  const outline = await classTopicOutline(orgId, classId);
  if (!outline.chapter)
    return (
      <Card>
        <EmptyState
          size="compact"
          title="No chapter linked"
          description={audience === 'teacher' ? 'Link this class to a chapter with “Edit class details” to see its topics here.' : 'Your teacher hasn’t linked this class to a chapter.'}
        />
      </Card>
    );
  const planned = outline.topics.filter((t) => t.planned).length;
  return (
    <Card>
      <CardHeader
        title={outline.chapter.name}
        description={[outline.subject?.name, planned ? `${planned} of ${outline.topics.length} topics planned for this class` : `${outline.topics.length} topics`].filter(Boolean).join(' · ')}
      />
      <CardBody>
        <ol className="grid gap-2">
          {outline.topics.map((t, i) => (
            <li key={t.id} className="flex items-center gap-2 text-small">
              {t.planned ? <CheckCircle2 aria-hidden className="size-4 text-accent-ink" /> : <Circle aria-hidden className="size-4 text-ink-3" />}
              <span className="tabular text-ink-3">{i + 1}.</span>
              <span className={t.planned ? 'font-semibold text-ink' : 'text-ink-2'}>{t.name}</span>
              {t.planned && <span className="sr-only">(planned for this class)</span>}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
