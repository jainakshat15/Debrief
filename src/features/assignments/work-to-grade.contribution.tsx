import { Award } from 'lucide-react';
import { Stat } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { plural, shortAgo } from './components/format';
import { workToGradeSummary } from './server/grading';

/** Dashboard counter "Work to grade" (contributed by `assignments`, hidden when it is off). */
export default async function WorkToGradeCounter({ orgId, teacherId }: DashboardWidgetProps) {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== orgId || ctx.userId !== teacherId || !isEnabled(ctx, 'assignments')) return null;
  const summary = await workToGradeSummary(ctx);
  const quizzes = isEnabled(ctx, 'quizzes');
  return (
    <Stat
      label="Work to grade"
      value={summary.count}
      tone={summary.count ? 'warning' : undefined}
      icon={<Award aria-hidden />}
      href="/teach/grading"
      hint={
        summary.count
          ? `${plural(summary.items, 'item')} · oldest ${shortAgo(summary.oldestAt)}`
          : 'Nothing waiting'
      }
      info={
        quizzes
          ? 'Student submissions that need a mark from you, such as assignments and written quiz answers. Quiz questions with set answers mark themselves and are not counted.'
          : 'Student submissions that need a mark from you, such as assignments and regrade requests.'
      }
    />
  );
}
