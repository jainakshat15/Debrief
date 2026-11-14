import 'server-only';
import { getTeacherContext } from '@/lib/context';
import { teacherBatches } from '../server/runtime';
import { AssistantChat } from './assistant-chat';

interface PanelProps {
  userId: string;
  orgId: string | null;
  audience: 'teacher' | 'student';
}

/**
 * The assistant panel for the teacher shell's launcher (`SHELL_SLOTS.assistantPanel`). Renders nothing for students
 * or when the assistant is off; the conversation itself loads on first open.
 */
export default async function AssistantPanel({ audience }: PanelProps) {
  if (audience !== 'teacher') return null;
  const ctx = await getTeacherContext();
  if (!ctx.features.has('assistant')) return null;
  const batches = await teacherBatches(ctx);
  return (
    <AssistantChat
      scopeKey={`${ctx.userId}:${ctx.orgId}`}
      teacherName={ctx.viewer.name}
      features={[...ctx.features]}
      tierLabel={ctx.aiTier.label}
      batchName={batches[0]?.name ?? null}
    />
  );
}
