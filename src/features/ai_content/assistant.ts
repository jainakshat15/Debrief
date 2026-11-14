import 'server-only';
import { and, eq, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { topics } from '@/db/schema';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { getDb } from '@/lib/db';
import { isEnabled } from '@/lib/features';
import { zId } from '@/lib/validation';
import { startGeneration } from './server/generate';

async function findTopics(orgId: string, names: string[]) {
  const out: { id: string; name: string }[] = [];
  for (const name of names) {
    const [row] = await getDb()
      .select({ id: topics.id, name: topics.name })
      .from(topics)
      .where(and(eq(topics.orgId, orgId), ilike(topics.name, `%${name.replace(/[%_]/g, '')}%`)))
      .limit(1);
    if (row && !out.some((t) => t.id === row.id)) out.push(row);
  }
  return out;
}

const makeQuiz = defineAssistantTool({
  name: 'ai_content_make_quiz',
  feature: 'ai_content',
  kind: 'action',
  description:
    'Draft a quiz with AI on syllabus topics (by name) or a free-text topic. It lands as a draft in the library for the teacher to review and share.',
  input: z.object({
    topics: z.array(z.string().min(1).max(120)).min(1).max(10),
    count: z.number().int().min(1).max(30).default(10),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).default('mixed'),
    questionKinds: z.array(z.enum(['single', 'multi', 'true_false', 'short', 'numeric'])).default(['single', 'true_false']),
  }),
  summarize: (input) => `Draft a ${input.count}-question quiz on ${input.topics.join(', ')}`,
  run: async (input, ctx) => {
    if (!isEnabled(ctx, 'quizzes')) return { ok: false, message: 'Quizzes are not turned on.' };
    const found = await findTopics(ctx.orgId, input.topics);
    const { itemId } = await startGeneration(
      ctx,
      found.length
        ? { type: 'quiz', source: 'topic', topicIds: found.map((t) => t.id), count: input.count, difficulty: input.difficulty, questionKinds: input.questionKinds }
        : {
            type: 'quiz',
            source: 'text',
            text: `Make a quiz about: ${input.topics.join(', ')}. Cover the key ideas a student should know.`,
            count: input.count,
            difficulty: input.difficulty,
            questionKinds: input.questionKinds,
          },
    );
    return { ok: true, message: 'The AI is writing the quiz. It will be a draft in your library.', href: `/teach/library/${itemId}` };
  },
});

const generateForClass = defineAssistantTool({
  name: 'ai_content_generate_for_class',
  feature: 'ai_content',
  kind: 'action',
  description: 'Generate study notes, flashcards or a practice set from a class (its summary and transcript). Lands as a draft.',
  input: z.object({
    classId: zId('cls'),
    type: z.enum(['notes', 'flashcards', 'practice', 'cheatsheet']),
    count: z.number().int().min(1).max(30).default(8),
  }),
  summarize: (input) => `Generate ${input.type} from class ${input.classId}`,
  run: async (input, ctx) => {
    const { itemId } = await startGeneration(ctx, { type: input.type, source: 'class', classId: input.classId, count: input.count });
    return { ok: true, message: 'The AI is writing it. It will be a draft in your library.', href: `/teach/library/${itemId}` };
  },
});


/** Assistant tools of this module (defineAssistantTool). Offered only when the feature is effective. */
export const assistantTools: readonly AssistantTool[] = [makeQuiz, generateForClass];
