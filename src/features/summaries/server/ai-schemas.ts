import { z } from 'zod';

/** Structured outputs requested from the AI gateway (validated with one repair retry by `@/lib/ai`). */

export const detectedTopicsSchema = z.object({
  topics: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        startSec: z.number().min(0),
        endSec: z.number().min(0),
      }),
    )
    .min(1)
    .max(20),
});
export type DetectedTopics = z.infer<typeof detectedTopicsSchema>;

export const chunkNotesSchema = z.object({
  notes: z.array(z.string().max(400)).max(30),
  topics: z.array(z.object({ title: z.string().max(120), startSec: z.number(), endSec: z.number() })).max(10),
  moments: z.array(z.object({ atSec: z.number(), title: z.string().max(120), text: z.string().max(400) })).max(10),
});
export type ChunkNotes = z.infer<typeof chunkNotesSchema>;

export const topicSummarySchema = z.object({
  title: z.string().min(1).max(120),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  summary: z.string().min(1).max(2000),
  points: z.array(z.string().max(400)).max(8),
  examples: z.array(z.string().max(300)).max(5),
  signal: z.enum(['good', 'mixed', 'weak']),
  teacherNote: z.string().max(400),
  concepts: z.array(z.object({ term: z.string().max(80), definition: z.string().max(400) })).max(6),
});
export type TopicSummary = z.infer<typeof topicSummarySchema>;

export const classSummarySchema = z.object({
  tldr: z.string().min(1).max(800),
  topics: z.array(topicSummarySchema).min(1).max(20),
  keyMoments: z.array(z.object({ atSec: z.number().min(0), title: z.string().max(120), text: z.string().max(500) })).max(12),
  followUps: z.array(z.string().max(300)).max(8),
  actionItems: z.object({
    teacher: z.array(z.string().max(300)).max(8),
    students: z.array(z.string().max(300)).max(8),
  }),
});
export type ClassSummaryOutput = z.infer<typeof classSummarySchema>;

export const tldrSchema = z.object({ tldr: z.string().min(1).max(800) });
