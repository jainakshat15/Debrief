import 'server-only';
import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { requireFeature } from '@/lib/features/engine';
import { zId } from '@/lib/validation';
import { classesToReview, getTeacherSummary, publishSummary, regenerate } from './server/service';

const reviewListTool = defineAssistantTool({
  name: 'summaries_classes_to_review',
  feature: 'summaries',
  kind: 'read',
  description: 'Recorded classes waiting for the teacher’s quick review before the summary is written.',
  input: z.object({}),
  run: async (_input, ctx) => {
    requireFeature(ctx, 'summaries');
    const rows = await classesToReview({ orgId: ctx.orgId, teacherId: ctx.userId });
    return rows.map((r) => ({ classId: r.id, title: r.title, startsAt: r.startsAt.toISOString() }));
  },
});

const readSummaryTool = defineAssistantTool({
  name: 'summaries_get_summary',
  feature: 'summaries',
  kind: 'read',
  description: 'The summary of one class: TL;DR, topics with times and key points, key moments, follow-ups and whether it is shared.',
  input: z.object({ classId: zId('cls') }),
  run: async ({ classId }, ctx) => {
    const d = await getTeacherSummary(ctx, classId);
    return {
      status: d.summary?.status ?? 'none',
      shared: !!d.summary?.publishedAt,
      tldr: d.summary?.tldr,
      topics: d.topics.map((t) => ({ title: t.title, startSec: t.startSec, endSec: t.endSec, points: t.points })),
      keyMoments: d.moments,
      followUps: d.summary?.followUps ?? [],
    };
  },
});

const regenerateTool = defineAssistantTool({
  name: 'summaries_regenerate',
  feature: 'summaries',
  kind: 'action',
  description: 'Rewrites a class summary with AI: the whole summary ("all"), only the TL;DR ("tldr"), or one topic (its id). The current version is kept in the history.',
  input: z.object({ classId: zId('cls'), section: z.union([z.literal('all'), z.literal('tldr'), zId('ctp')]).default('all') }),
  summarize: (i) => (i.section === 'all' ? 'Rewrite the whole class summary' : i.section === 'tldr' ? 'Rewrite the TL;DR' : 'Rewrite one topic of the summary'),
  run: async (input, ctx) => regenerate(ctx, input),
});

const publishTool = defineAssistantTool({
  name: 'summaries_publish',
  feature: 'summaries',
  kind: 'action',
  description: 'Shares a class summary with students (all batches of the class, or the batch ids given). Students are notified.',
  input: z.object({ classId: zId('cls'), batchIds: z.array(zId('bat')).default([]) }),
  summarize: () => 'Share the class summary with students',
  run: async (input, ctx) => publishSummary(ctx, input),
});

export const assistantTools: readonly AssistantTool[] = [reviewListTool, readSummaryTool, regenerateTool, publishTool];
