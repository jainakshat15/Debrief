import { z } from 'zod';
import { zId } from '@/lib/validation';

export const CONTENT_TYPE_OPTIONS = [
  { value: 'quiz', label: 'Quiz' },
  { value: 'flashcards', label: 'Flashcards' },
  { value: 'notes', label: 'Study notes' },
  { value: 'practice', label: 'Practice set' },
] as const;

export const SECTION_OPTIONS = [
  { key: 'summary', label: 'Topics and summary', description: 'Topic-wise breakdown with key points and examples' },
  { key: 'recording', label: 'Recording and transcript', description: 'Video replay with a searchable transcript' },
  { key: 'todos', label: 'Action items', description: 'Follow-ups for you and to-dos you can share with students' },
  { key: 'content', label: 'Learning content', description: 'AI-created or uploaded material you can assign' },
  { key: 'qa', label: 'Q&A discussion', description: 'A space for students to ask questions about this class' },
] as const;

export const EMPHASIS_CHIPS = [
  'Common mistakes students made',
  'Exam relevance',
  'Worked examples',
  'Questions students asked',
  'Keep it short',
] as const;

const sec = z.number().min(0).max(24 * 3600).nullable().optional();

export const reviewSchema = z.object({
  classId: zId('cls'),
  mode: z.enum(['auto', 'check', 'manual']),
  topics: z
    .array(
      z.object({
        id: zId('ctp').optional(),
        title: z.string().trim().max(120),
        startSec: sec,
        endSec: sec,
        syllabusTopicId: zId('top').nullable().optional(),
      }),
    )
    .max(30)
    .default([]),
  notes: z.string().max(2000).default(''),
  sections: z.object({
    summary: z.boolean(),
    recording: z.boolean(),
    todos: z.boolean(),
    content: z.boolean(),
    qa: z.boolean(),
  }),
  contentTypes: z.array(z.enum(['quiz', 'flashcards', 'notes', 'practice'])).max(4).default([]),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).default('mixed'),
});

export const regenerateSchema = z.object({
  classId: zId('cls'),
  section: z.union([z.literal('all'), z.literal('tldr'), zId('ctp')]),
});

export const updateSummarySchema = z.object({
  classId: zId('cls'),
  tldr: z.string().trim().min(1, 'Write a short summary').max(800).optional(),
  followUps: z.array(z.string().max(300)).max(12).optional(),
});

export const updateTopicSchema = z.object({
  classId: zId('cls'),
  topicId: zId('ctp'),
  title: z.string().trim().min(1, 'Give the topic a name').max(120).optional(),
  summary: z.string().max(2000).optional(),
  points: z.array(z.string().max(400)).max(12).optional(),
  examples: z.array(z.string().max(300)).max(8).optional(),
});

export const publishSchema = z.object({
  classId: zId('cls'),
  batchIds: z.array(zId('bat')).max(20).default([]),
});

export const classRefSchema = z.object({ classId: zId('cls') });

/** Quick review step 1: the class's place in the syllabus. */
export const classIdentitySchema = z.object({
  classId: zId('cls'),
  subjectId: zId('sub').nullable(),
  chapterId: zId('chp').nullable(),
  topicIds: z.array(zId('top')).max(50).default([]),
});

export const addActionItemSchema = z.object({
  classId: zId('cls'),
  audience: z.enum(['teacher', 'student']),
  text: z.string().trim().min(1, 'Write the action item').max(300),
  /** A student of the class; empty = everyone. */
  studentId: zId().nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

export const actionItemDoneSchema = z.object({ id: zId('act'), done: z.boolean() });
export const actionItemRefSchema = z.object({ id: zId('act') });

export const versionRefSchema =z.object({ classId: zId('cls'), versionId: z.string().regex(/^smv_[0-9a-z]+$/) });
