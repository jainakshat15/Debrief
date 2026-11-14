import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { batchCoverage, getSyllabusTree, saveOutline } from './server/service';

/** Assistant tools of `syllabus`. */

const syllabusOfBatch = defineAssistantTool({
  name: 'syllabus_of_batch',
  feature: 'syllabus',
  kind: 'read',
  description: 'The syllabus (subjects → chapters → topics, with ids) of the workspace, or only the subjects a batch studies.',
  input: z.object({ batchId: z.string().optional() }),
  async run(input, ctx) {
    const tree = await getSyllabusTree(ctx);
    return tree.subjects
      .filter((s) => !input.batchId || s.batchIds.includes(input.batchId))
      .map((s) => ({
        id: s.id,
        name: s.name,
        chapters: s.chapters.map((c) => ({ id: c.id, name: c.name, topics: c.topics.map((t) => ({ id: t.id, name: t.name })) })),
      }));
  },
});

const coverage = defineAssistantTool({
  name: 'syllabus_coverage',
  feature: 'syllabus',
  kind: 'read',
  description: 'Which topics a batch has been taught, which are planned and which are not yet, from its classes.',
  input: z.object({ batchId: z.string().min(1) }),
  async run(input, ctx) {
    const c = await batchCoverage(ctx, input.batchId);
    return c.subjects.map((s) => ({
      subject: s.name,
      taught: s.taught,
      total: s.total,
      notYet: s.chapters.flatMap((ch) => ch.topics.filter((t) => t.state === 'not_yet').map((t) => `${ch.name}: ${t.name}`)),
    }));
  },
});

const addTopics = defineAssistantTool({
  name: 'syllabus_add_topics',
  feature: 'syllabus',
  kind: 'action',
  description: 'Adds topics to the end of a chapter (by chapter id). Existing topics are kept.',
  input: z.object({ chapterId: z.string().min(1), topics: z.array(z.string().trim().min(1).max(160)).min(1).max(50) }),
  summarize: (i) => `Add ${i.topics.length} topic${i.topics.length === 1 ? '' : 's'}: ${i.topics.slice(0, 3).join(', ')}${i.topics.length > 3 ? '…' : ''}`,
  async run(input, ctx) {
    const tree = await getSyllabusTree(ctx);
    const subject = tree.subjects.find((s) => s.chapters.some((c) => c.id === input.chapterId));
    if (!subject) return { error: 'Chapter not found' };
    const r = await saveOutline(ctx, {
      subjectId: subject.id,
      chapters: subject.chapters.map((c) => ({
        id: c.id,
        name: c.name,
        topics: [...c.topics.map((t) => ({ id: t.id, name: t.name })), ...(c.id === input.chapterId ? input.topics.map((name) => ({ name })) : [])],
      })),
    });
    return { added: input.topics.length, subjectId: r.subjectId };
  },
});

export const assistantTools: readonly AssistantTool[] = [syllabusOfBatch, coverage, addTopics];
