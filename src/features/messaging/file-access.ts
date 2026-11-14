import 'server-only';
import { and, arrayContains, eq, isNull } from 'drizzle-orm';
import { messages } from '@/db/schema';
import { getDb } from '@/lib/db';
import type { FileAccessRequest } from '@/lib/features/types';
import { isParticipant } from './server/conversations';

/** Message attachments: readable by everyone currently in the conversation the file was sent to. */
export async function canReadFile(req: FileAccessRequest): Promise<boolean> {
  if (req.file.feature !== 'messaging' || !req.file.orgId) return false;
  const rows = await getDb()
    .select({ conversationId: messages.conversationId })
    .from(messages)
    .where(
      and(eq(messages.orgId, req.file.orgId), arrayContains(messages.fileIds, [req.file.id]), isNull(messages.deletedAt)),
    )
    .limit(5);
  for (const r of rows) if (await isParticipant(r.conversationId, req.viewer.userId)) return true;
  return false;
}
