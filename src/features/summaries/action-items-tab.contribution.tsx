import 'server-only';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { FeatureOff, tabErrorState } from '@/features/recording/ui';
import { teacherContextForTab } from '@/features/recording';
import { isEnabled } from '@/lib/features/engine';
import type { ClassTabProps } from '@/lib/features/types';
import { ActionItemsBoard } from './components/action-items-board';
import { getActionItems } from './server/action-items';

/** Class tab "Action items" (teacher only): follow-ups for the teacher and to-dos for students. */
export default async function ActionItemsTab({ classId, orgId }: ClassTabProps) {
  const ctx = await teacherContextForTab(orgId);
  if (!isEnabled(ctx, 'summaries')) return <FeatureOff feature="AI class summaries" audience="teacher" />;
  const res = await getActionItems(ctx, classId).then(
    (data) => ({ ok: true as const, data }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!res.ok) return tabErrorState(res.error, 'AI class summaries', 'teacher');
  return <ActionItemsBoard data={res.data} timeZone={ctx.timeZone} />;
}
