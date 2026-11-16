import 'server-only';
import { Check, ListTodo } from 'lucide-react';
import { Card, CardBody, CardHeader, EmptyState, Link, ProgressBar } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import type { StudentActionItem } from '../server/action-items';

/** Student profile → "Action items": the student's class to-dos and which ones they ticked off (prototype card). */
export function ActionItemsCard({
  data,
  firstName,
  timeZone,
}: {
  data: { items: StudentActionItem[]; done: number; total: number };
  firstName: string;
  timeZone: string;
}) {
  const shown = data.items.slice(0, 6);
  return (
    <Card data-card="student_insights.action-items">
      <CardHeader
        title="Action items"
        info={`To-dos from your class summaries that ${firstName} can see, and whether ${firstName} ticked them off.`}
        actions={
          <span className="text-small text-ink-3">
            {data.done} of {data.total} done
          </span>
        }
      />
      <CardBody>
        {data.total === 0 ? (
          <EmptyState
            size="compact"
            icon={<ListTodo />}
            title="No action items yet."
            description="To-dos you add to a class's Action items show up here once its summary is shared."
          />
        ) : (
          <>
            <ProgressBar
              label={`${data.done} of ${data.total} action items done`}
              hideLabel
              value={data.done}
              max={data.total}
              tone={data.done === data.total ? 'success' : 'accent'}
              size="sm"
            />
            <ul className="grid gap-2.5" aria-label={`${firstName}'s action items`}>
              {shown.map((t) => (
                <li key={t.id} className="flex items-start gap-2.5">
                  <span
                    className={
                      t.done
                        ? 'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success text-accent-contrast'
                        : 'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-line-strong'
                    }
                  >
                    {t.done ? <Check aria-hidden className="size-3" strokeWidth={3} /> : null}
                    <span className="sr-only">{t.done ? 'Done:' : 'Not done:'}</span>
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className={t.done ? 'text-small text-ink-3 line-through' : 'text-small text-ink'}>{t.text}</span>
                    <span className="text-caption text-ink-3">
                      <Link href={`/teach/classes/${t.classId}?tab=action-items`} variant="muted">
                        {t.classTitle}
                      </Link>
                      {t.dueAt ? ` · due ${formatDate(t.dueAt, { timeZone })}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {data.total > shown.length && (
              <p className="text-caption text-ink-3">
                {data.total - shown.length} more on the class pages.
              </p>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
