import { ClipboardCheck } from 'lucide-react';
import { Stat } from '@/components/ui';
import { isFeatureEnabledFor } from '@/lib/features/engine';
import type { DashboardWidgetProps } from '@/lib/features/types';
import { classesToReview } from './server/service';

/** Dashboard counter "Classes to review": recorded classes waiting for the teacher's quick review. */
export default async function ClassesToReview({ orgId, teacherId }: DashboardWidgetProps) {
  if (!(await isFeatureEnabledFor({ teacherId, orgId }, 'summaries'))) return null;
  const rows = await classesToReview({ orgId, teacherId });
  const first = rows[0];
  return (
    <Stat
      label="Classes to review"
      value={rows.length}
      icon={<ClipboardCheck />}
      tone={rows.length ? 'warning' : 'neutral'}
      info="Recorded classes waiting for your quick review. Students see nothing until you review and share."
      hint={rows.length ? `Oldest: ${first?.title ?? ''}` : 'All caught up'}
      {...(first ? { href: `/teach/classes/${first.id}` } : {})}
    />
  );
}
