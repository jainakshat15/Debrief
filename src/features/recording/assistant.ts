import 'server-only';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { classes } from '@/db/schema';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { getDb, inOrg } from '@/lib/db';
import { requireFeature } from '@/lib/features/engine';
import { recallEnabled } from '@/lib/recall';
import { zHttpUrl, zId } from '@/lib/validation';
import { recordAdHoc, sendBotToClass } from './server/adhoc';
import { recordingStatusFor, searchTranscripts } from './server/queries';

const classStatusTool = defineAssistantTool({
  name: 'recording_class_status',
  feature: 'recording',
  kind: 'read',
  description:
    "Lists the teacher's recent and upcoming classes with their status (scheduled, joining, recording, processing, needs review, ready, failed) and any recording failure reason.",
  input: z.object({ limit: z.number().int().min(1).max(30).default(10) }),
  run: async ({ limit }, ctx) => {
    requireFeature(ctx, 'recording');
    const rows = await getDb()
      .select({ id: classes.id, title: classes.title, status: classes.status, startsAt: classes.startsAt, failureReason: classes.failureReason })
      .from(classes)
      .where(inOrg(classes, ctx.orgId, eq(classes.teacherId, ctx.userId)))
      .orderBy(desc(classes.startsAt))
      .limit(limit);
    const recs = await recordingStatusFor(ctx, rows.map((r) => r.id));
    return rows.map((r) => ({
      ...r,
      startsAt: r.startsAt.toISOString(),
      recording: recs.find((x) => x.classId === r.id) ?? null,
    }));
  },
});

const searchTool = defineAssistantTool({
  name: 'recording_search_transcripts',
  feature: 'recording',
  kind: 'read',
  description:
    'Searches the transcripts of the teacher\'s recorded classes ("what did I say about Dijkstra?"). Returns matching lines with class, time in the recording (seconds) and speaker.',
  input: z.object({ query: z.string().min(2).max(200) }),
  run: async ({ query }, ctx) => searchTranscripts(ctx, query),
});

const sendBotTool = defineAssistantTool({
  name: 'recording_send_bot_now',
  feature: 'recording',
  available: recallEnabled,
  kind: 'action',
  description:
    'Sends the recording bot to a meeting link right now. Pass classId to record an existing class, or a title to create a new class for an ad-hoc meeting.',
  input: z.object({
    meetingUrl: zHttpUrl,
    classId: zId('cls').optional(),
    title: z.string().min(1).max(200).optional(),
  }),
  summarize: (input) => `Send the recording bot to ${input.meetingUrl}${input.title ? ` for "${input.title}"` : ''}`,
  run: async (input, ctx) => {
    if (input.classId) return sendBotToClass(ctx, { classId: input.classId, meetingUrl: input.meetingUrl });
    return recordAdHoc(ctx, { title: input.title ?? 'Recorded meeting', meetingUrl: input.meetingUrl, batchIds: [] });
  },
});

/** Assistant tools of this module. Offered only when the feature is effective. */
export const assistantTools: readonly AssistantTool[] = [classStatusTool, searchTool, sendBotTool];
