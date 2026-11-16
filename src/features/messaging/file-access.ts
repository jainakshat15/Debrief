import 'server-only';
import { and, arrayContains, eq, isNull } from 'drizzle-orm';
import { conversations, messages } from '@/db/schema';
import { getDb } from '@/lib/db';
import { isFeatureEnabledFor, studentFeaturesFor } from '@/lib/features/engine';
import type { FileAccessRequest } from '@/lib/features/types';
import { isParticipant } from './server/conversations';

/** Messaging must still be on for the conversation's teacher (student side, with the portal, for everyone else). */
async function messagingOnFor(conv: { teacherId: string | null; orgId: string }, viewerId: string): Promise<boolean> {
  if (!conv.teacherId) return false;
  const owner = { teacherId: conv.teacherId, orgId: conv.orgId };
  if (!(await isFeatureEnabledFor(owner, 'messaging'))) return false;
  if (viewerId === conv.teacherId) return true;
  return (await studentFeaturesFor(owner)).features.has('messaging') || (await isTeacherViewer(conv, viewerId));
}

/** Other teachers in a batch conversation read with their own `messaging` on. */
async function isTeacherViewer(conv: { orgId: string }, viewerId: string): Promise<boolean> {
  return isFeatureEnabledFor({ teacherId: viewerId, orgId: conv.orgId }, 'messaging');
}

/**
 * Message attachments: readable by everyone currently in the conversation the file was sent to, while messaging is
 * on for the conversation's teacher (a feature that is off leaves no working endpoint).
 */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  if (req.file.feature !== 'messaging' || !req.file.orgId) return false;
  const rows = await getDb()
    .select({ conversationId: messages.conversationId, teacherId: conversations.teacherId, orgId: conversations.orgId })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(
      and(eq(messages.orgId, req.file.orgId), arrayContains(messages.fileIds, [req.file.id]), isNull(messages.deletedAt)),
    )
    .limit(5);
  for (const r of rows) {
    if (!(await isParticipant(r.conversationId, req.viewer.userId))) continue;
    if (await messagingOnFor(r, req.viewer.userId)) return true;
  }
  return false;
}
