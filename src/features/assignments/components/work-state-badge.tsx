import { Badge, Cluster, type Tone } from '@/components/ui';
import type { WorkState } from '../policy';

/** How a student's work shows to the teacher (prototype wording). */
const STATE: Record<WorkState, { label: string; tone: Tone }> = {
  assigned: { label: 'Not submitted', tone: 'neutral' },
  missing: { label: 'Missed', tone: 'danger' },
  submitted: { label: 'To grade', tone: 'warning' },
  late: { label: 'To grade', tone: 'warning' },
  graded: { label: 'Graded', tone: 'success' },
  returned: { label: 'Returned for redo', tone: 'info' },
};

export function WorkStateBadge({ state, late }: { state: WorkState; late?: boolean }) {
  const s = STATE[state];
  const showLate = state === 'late' || (late && (state === 'graded' || state === 'submitted'));
  return (
    <Cluster gap="xs">
      <Badge tone={s.tone}>{s.label}</Badge>
      {showLate && <Badge tone="danger">Late</Badge>}
    </Cluster>
  );
}
