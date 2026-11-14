import 'server-only';
import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { answerQuestion, questionInbox } from './server/service';

const unansweredTool = defineAssistantTool({
  name: 'class_qa_unanswered_questions',
  feature: 'class_qa',
  kind: 'read',
  description: 'Student questions about class recordings that are waiting for the teacher’s reply (oldest first), with class, time in the recording and any AI-suggested answer.',
  input: z.object({ limit: z.number().int().min(1).max(50).default(10) }),
  run: async ({ limit }, ctx) => {
    const rows = await questionInbox(ctx, 'open');
    return rows.slice(0, limit).map((q) => ({
      questionId: q.id,
      class: q.classTitle,
      atSec: q.atSec,
      student: q.author,
      text: q.text,
      suggestedAnswer: q.aiSuggestion,
    }));
  },
});

const answerTool = defineAssistantTool({
  name: 'class_qa_answer_question',
  feature: 'class_qa',
  kind: 'action',
  description: 'Sends the teacher’s answer to a student question (the student is notified). makePublic shares the question and answer with the class.',
  input: z.object({
    questionId: z.string().regex(/^cq_[0-9a-z]+$/),
    body: z.string().min(1).max(4000),
    makePublic: z.boolean().default(false),
  }),
  summarize: (i) => `Answer the question${i.makePublic ? ' and share it with the class' : ''}: "${i.body.slice(0, 80)}"`,
  run: async (input, ctx) => answerQuestion(ctx, input),
});

export const assistantTools: readonly AssistantTool[] = [unansweredTool, answerTool];
