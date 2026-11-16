import { z } from 'zod';
import type { IdPrefix } from '@/lib/ids';
import { zId } from '@/lib/validation';

/** Inputs for AI generation and refinement, and the structured-output schemas the AI must follow. Isomorphic. */

const id = (prefix: IdPrefix) => zId(prefix);

export const GENERATABLE_TYPES = ['quiz', 'notes', 'flashcards', 'practice', 'cheatsheet', 'case_study'] as const;
export type GeneratableType = (typeof GENERATABLE_TYPES)[number];

export const TONES = { friendly: 'Friendly', neutral: 'Neutral', exam: 'Exam-style' } as const;
export type Tone = keyof typeof TONES;

export const zQuestionKind = z.enum(['single', 'multi', 'true_false', 'short', 'numeric', 'long']);

export const startGenerationSchema = z
  .object({
    type: z.enum(GENERATABLE_TYPES),
    source: z.enum(['class', 'topic', 'text']),
    classId: id('cls').nullable().optional(),
    subjectId: id('sub').nullable().optional(),
    chapterId: id('chp').nullable().optional(),
    topicIds: z.array(id('top')).max(30).default([]),
    /** Topic weightage (topicId → 0–100). */
    weights: z.record(z.string(), z.number().min(0).max(100)).optional(),
    text: z.string().trim().max(30_000, 'Paste at most 30,000 characters').nullable().optional(),
    count: z.number().int().min(1, 'At least 1').max(40, 'At most 40'),
    questionKinds: z.array(zQuestionKind).max(6).default(['single']),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).nullable().optional(),
    tone: z.enum(['friendly', 'neutral', 'exam']).default('friendly'),
    instructions: z.string().trim().max(1_000).nullable().optional(),
    title: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.source === 'class' && !v.classId) {
      ctx.addIssue({ code: 'custom', path: ['classId'], message: 'Pick a class' });
    }
    if (v.source === 'topic' && v.topicIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['topicIds'], message: 'Pick at least one topic' });
    }
    if (v.source === 'text' && (v.text ?? '').trim().length < 40) {
      ctx.addIssue({ code: 'custom', path: ['text'], message: 'Paste at least a few sentences (40 characters)' });
    }
  });
export type StartGenerationInput = z.input<typeof startGenerationSchema>;
export type GenerationRequest = z.output<typeof startGenerationSchema>;

export const REFINE_INSTRUCTIONS = {
  easier: 'Make it easier',
  harder: 'Make it harder',
  shorter: 'Make it shorter',
  examples: 'Add examples',
  regenerate: 'Write it again',
  custom: 'Your own instruction',
} as const;
export type RefineInstruction = keyof typeof REFINE_INSTRUCTIONS;

export const refineSchema = z
  .object({
    itemId: id('cnt'),
    instruction: z.enum(['easier', 'harder', 'shorter', 'examples', 'regenerate', 'custom']),
    prompt: z.string().trim().max(1_000).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.instruction === 'custom' && !(v.prompt ?? '').trim()) {
      ctx.addIssue({ code: 'custom', path: ['prompt'], message: 'Say what to change' });
    }
  });
export type RefineInput = z.input<typeof refineSchema>;

export const draftQuestionsSchema = z.object({
  classId: id('cls').nullable().optional(),
  topicIds: z.array(id('top')).max(30).default([]),
  weights: z.record(z.string(), z.number().min(0).max(100)).optional(),
  count: z.number().int().min(1, 'At least 1').max(30, 'At most 30'),
  kinds: z.array(zQuestionKind).min(1, 'Pick at least one question type').max(6),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).nullable().optional(),
  /** Questions already in the quiz (prompts), so the AI avoids repeats. */
  avoid: z.array(z.string().max(500)).max(200).default([]),
});
export type DraftQuestionsInput = z.input<typeof draftQuestionsSchema>;

export const regenerateQuestionSchema = z.object({
  classId: id('cls').nullable().optional(),
  topicIds: z.array(id('top')).max(30).default([]),
  kind: zQuestionKind,
  prompt: z.string().max(5_000),
  topicId: id('top').nullable().optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable().optional(),
  instruction: z.enum(['easier', 'harder', 'regenerate']).default('regenerate'),
});
export type RegenerateQuestionInput = z.input<typeof regenerateQuestionSchema>;

// ---------------------------------------------------------------- AI output (structured output schemas)

export const aiQuestionSchema = z.object({
  kind: zQuestionKind,
  prompt: z.string(),
  options: z.array(z.string()),
  correctIndexes: z.array(z.number().int()),
  acceptedAnswers: z.array(z.string()),
  numericAnswer: z.number().nullable(),
  tolerance: z.number().nullable(),
  explanation: z.string().nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable(),
  topic: z.string().nullable(),
});
export type AiQuestion = z.infer<typeof aiQuestionSchema>;

export const aiQuizSchema = z.object({ title: z.string(), questions: z.array(aiQuestionSchema).min(1) });
export const aiQuestionsSchema = z.object({ questions: z.array(aiQuestionSchema).min(1) });
export const aiSectionsSchema = z.object({
  title: z.string(),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })).min(1),
});
export const aiFlashcardsSchema = z.object({
  title: z.string(),
  cards: z.array(z.object({ front: z.string(), back: z.string(), topic: z.string().nullable() })).min(1),
});
export const aiPracticeSchema = z.object({
  title: z.string(),
  problems: z
    .array(z.object({ prompt: z.string(), hint: z.string().nullable(), solution: z.string().nullable() }))
    .min(1),
});

// ---------------------------------------------------------------- assignment drafts (assignment form "Draft with AI")

/** What kind of work the drafted assignment asks for. */
export const ASSIGNMENT_DRAFT_KINDS = {
  practice: 'Practice problems',
  written: 'Written answer',
  project: 'Small project',
} as const;
export type AssignmentDraftKind = keyof typeof ASSIGNMENT_DRAFT_KINDS;

export const draftAssignmentSchema = z
  .object({
    classId: id('cls').nullable().optional(),
    topicIds: z.array(id('top')).max(30).default([]),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).nullable().optional(),
    kind: z.enum(['practice', 'written', 'project']).default('practice'),
    /** Marks the teacher already set; the draft keeps them (absent or 0 = the AI suggests). */
    marks: z.number().int().min(0).max(1000).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.classId && v.topicIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['topicIds'], message: 'Pick a class or at least one topic first' });
    }
  });
export type DraftAssignmentInput = z.input<typeof draftAssignmentSchema>;

export const aiAssignmentSchema = z.object({
  title: z.string(),
  instructions: z.string(),
  marks: z.number(),
  rubric: z.array(z.object({ label: z.string(), points: z.number() })),
});

export interface AssignmentDraft {
  title: string;
  instructions: string;
  marks: number;
  /** Suggested rubric; its points add up to `marks`. Empty when the AI gave none we could use. */
  rubric: { label: string; points: number }[];
}
