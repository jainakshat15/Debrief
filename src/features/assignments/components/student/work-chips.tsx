import { Award, CalendarClock } from 'lucide-react';
import { Badge, Cluster, DifficultyBadge, type DifficultyValue } from '@/components/ui';
import type { DueView, MarksView, StatusView } from './work-view';

/** The chips on every student work row: difficulty, due date, marks and the status pill. */
export function WorkChips({
  difficulty,
  due,
  marks,
  status,
}: {
  difficulty: DifficultyValue | null;
  due: DueView | null;
  marks: MarksView | null;
  status?: StatusView;
}) {
  return (
    <Cluster gap="xs" align="center">
      {status && (
        <Badge tone={status.tone} variant={status.tone === 'neutral' ? 'outline' : 'soft'} title={status.hint}>
          {status.label}
        </Badge>
      )}
      {difficulty && <DifficultyBadge level={difficulty} />}
      {due && (
        <Badge tone={due.tone} icon={<CalendarClock aria-hidden />}>
          {due.label}
        </Badge>
      )}
      {marks && (
        <Badge
          tone={marks.tone}
          icon={<Award aria-hidden />}
          title={marks.label === 'No marks' ? 'Not graded. Just finish it and mark it done.' : undefined}
        >
          {marks.label}
        </Badge>
      )}
    </Cluster>
  );
}
