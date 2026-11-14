import { Target } from 'lucide-react';
import { Stat } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { firstName } from './components/risk-badge';
import { fallingBehind, getThresholds } from './server/service';

/** Dashboard counter "Students falling behind": open flags for this teacher, riskiest first. */
export default async function StudentsFallingBehindCounter({ orgId, teacherId }: DashboardWidgetProps) {
  const ctx = await getTeacherContext();
  if (ctx.orgId !== orgId || ctx.userId !== teacherId || !isEnabled(ctx, 'student_insights')) return null;
  const [rows, t] = await Promise.all([fallingBehind(ctx), getThresholds(ctx)]);
  const names = rows.slice(0, 2).map((r) => firstName(r.name));
  const more = rows.length - names.length;
  const hint = rows.length ? `${names.join(', ')}${more > 0 ? ` +${more}` : ''}`.slice(0, 40) : 'Everyone on track';
  return (
    <Stat
      label="Students falling behind"
      value={rows.length}
      hint={hint}
      tone={rows.length ? 'danger' : undefined}
      icon={<Target />}
      href="/teach/students?risk=1"
      info={`Students with missed deadlines, an average score under ${t.averagePct}% or attendance under ${t.attendancePct}% in your classes, falling scores or no activity for ${t.inactiveDays} days. Open a student to see why.`}
    />
  );
}
