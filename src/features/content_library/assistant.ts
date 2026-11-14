import 'server-only';
import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { zId } from '@/lib/validation';
import { CONTENT_TYPES } from '@/db/schema/content';
import { CONTENT_TYPE_META } from './lib/content-types';
import { teacherBatches } from './server/audience';
import { listLibrary } from './server/items';
import { shareItems } from './server/shares';

const findContent = defineAssistantTool({
  name: 'content_find',
  feature: 'content_library',
  kind: 'read',
  description:
    'Find items in the teacher’s content library by words in the title or topic, optionally by type. Returns ids, titles, types, status and who has them.',
  input: z.object({
    query: z.string().max(200).default(''),
    type: z.enum(CONTENT_TYPES).nullable().optional(),
    limit: z.number().int().min(1).max(30).default(10),
  }),
  run: async (input, ctx) => {
    const q = input.query.trim().toLowerCase();
    const rows = (await listLibrary(ctx)).filter(
      (r) =>
        (!input.type || r.type === input.type) &&
        (!q || [r.title, ...r.topicNames, r.classTitle ?? ''].join(' ').toLowerCase().includes(q)),
    );
    return rows.slice(0, input.limit).map((r) => ({
      id: r.id,
      title: r.title,
      type: CONTENT_TYPE_META[r.type].label,
      status: r.status,
      batches: r.batches.map((b) => b.name),
      done: `${r.done}/${r.audience}`,
      href: r.type === 'quiz' ? `/teach/quizzes/${r.id}` : `/teach/library/${r.id}`,
    }));
  },
});

const shareWithBatch = defineAssistantTool({
  name: 'content_share_with_batch',
  feature: 'content_library',
  kind: 'action',
  description: 'Share a library item (by id) with one of the teacher’s batches (by name or id), with an optional close date.',
  input: z.object({
    itemId: zId('cnt'),
    batch: z.string().min(1).max(120),
    dueAt: z.coerce.date().nullable().optional(),
    message: z.string().max(500).nullable().optional(),
  }),
  summarize: (input) => `Share item ${input.itemId} with ${input.batch}`,
  run: async (input, ctx) => {
    const batches = await teacherBatches(ctx);
    const b = input.batch.toLowerCase();
    const batch = batches.find((x) => x.id === input.batch) ?? batches.find((x) => x.name.toLowerCase() === b) ??
      batches.find((x) => x.name.toLowerCase().includes(b));
    if (!batch) return { ok: false, message: `No batch called "${input.batch}". Your batches: ${batches.map((x) => x.name).join(', ')}` };
    const r = await shareItems(ctx, { itemIds: [input.itemId], batchIds: [batch.id], studentIds: [], dueAt: input.dueAt ?? null, message: input.message ?? null });
    return { ok: true, message: `Shared with ${batch.name} (${r.students} students).` };
  },
});

/** Assistant tools of this module (defineAssistantTool). Offered only when the feature is effective. */
export const assistantTools: readonly AssistantTool[] = [findContent, shareWithBatch];
