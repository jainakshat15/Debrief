import 'server-only';
import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { zId } from '@/lib/validation';
import { closeQuiz, getQuizResults, listTeacherQuizzes } from './server/results';

const quizResults = defineAssistantTool({
  name: 'quizzes_results',
  feature: 'quizzes',
  kind: 'read',
  description:
    'Results of one quiz (by id) or, without an id, headline numbers for every quiz: submitted, average %, needs grading.',
  input: z.object({ itemId: zId('cnt').nullable().optional() }),
  run: async (input, ctx) => {
    if (!input.itemId) {
      return (await listTeacherQuizzes(ctx)).slice(0, 20).map((q) => ({
        id: q.itemId,
        title: q.title,
        submitted: q.submitted,
        averagePercent: q.averagePercent,
        needsGrading: q.needsGrading,
        closed: !!q.closedAt,
      }));
    }
    const r = await getQuizResults(ctx, input.itemId);
    return {
      title: r.title,
      sharedWith: r.audience,
      submitted: r.submitted,
      averagePercent: r.averagePercent,
      passRate: r.passRate,
      needsGrading: r.needsGrading,
      students: r.students.map((s) => ({ name: s.name, bestPercent: s.bestPercent, attempts: s.attempts })),
      href: `/teach/quizzes/${r.itemId}`,
    };
  },
});

const weakQuestions = defineAssistantTool({
  name: 'quizzes_weak_questions',
  feature: 'quizzes',
  kind: 'read',
  description: 'Questions students got wrong most often (in one quiz, or across all quizzes), with the topic.',
  input: z.object({ itemId: zId('cnt').nullable().optional(), limit: z.number().int().min(1).max(20).default(5) }),
  run: async (input, ctx) => {
    const ids = input.itemId ? [input.itemId] : (await listTeacherQuizzes(ctx)).filter((q) => q.submitted > 0).map((q) => q.itemId).slice(0, 15);
    const out: { quiz: string; question: string; percentRight: number; topic: string | null }[] = [];
    for (const id of ids) {
      const r = await getQuizResults(ctx, id);
      for (const q of r.perQuestion) {
        if (q.percent !== null) out.push({ quiz: r.title, question: q.prompt.slice(0, 200), percentRight: q.percent, topic: q.topicName });
      }
    }
    return out.sort((a, b) => a.percentRight - b.percentRight).slice(0, input.limit);
  },
});

const closeQuizTool = defineAssistantTool({
  name: 'quizzes_close',
  feature: 'quizzes',
  kind: 'action',
  description: 'Close a quiz: no new attempts, and attempts in progress are submitted with what they have.',
  input: z.object({ itemId: zId('cnt') }),
  summarize: (input) => `Close quiz ${input.itemId}`,
  run: async (input, ctx) => {
    const r = await closeQuiz(ctx, input.itemId);
    return { ok: true, message: `Quiz closed. ${r.submitted} attempt(s) in progress were submitted.` };
  },
});

/** Assistant tools of this module (defineAssistantTool). Offered only when the feature is effective. */
export const assistantTools: readonly AssistantTool[] = [quizResults, weakQuestions, closeQuizTool];
