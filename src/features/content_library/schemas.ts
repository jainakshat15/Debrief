import { z } from 'zod';
import type { IdPrefix } from '@/lib/ids';
import { zHttpUrl, zId } from '@/lib/validation';

/** Zod schemas shared by the content forms and the content_library actions. */

const id = (prefix: IdPrefix) => zId(prefix);

export const zItemId = id('cnt');
export const zDifficulty = z.enum(['easy', 'medium', 'hard']);

export const sectionSchema = z.object({
  heading: z.string().trim().max(200, 'Keep the heading under 200 characters'),
  body: z.string().max(20_000, 'This section is too long (20,000 characters max)'),
});

export const flashcardSchema = z.object({
  front: z.string().trim().min(1, 'Write the front of the card').max(500),
  back: z.string().trim().min(1, 'Write the back of the card').max(2_000),
  topicId: z.string().nullable().optional(),
});

export const problemSchema = z.object({
  prompt: z.string().trim().min(1, 'Write the problem').max(5_000),
  hint: z.string().trim().max(2_000).optional(),
  solution: z.string().trim().max(10_000).optional(),
});

const sectioned = <T extends 'notes' | 'cheatsheet' | 'case_study'>(type: T) =>
  z.object({
    type: z.literal(type),
    sections: z.array(sectionSchema).min(1, 'Add at least one section').max(60),
  });

export const contentBodySchema = z.discriminatedUnion('type', [
  sectioned('notes'),
  sectioned('cheatsheet'),
  sectioned('case_study'),
  z.object({
    type: z.literal('flashcards'),
    cards: z.array(flashcardSchema).min(1, 'Add at least one card').max(200),
  }),
  z.object({
    type: z.literal('practice'),
    problems: z.array(problemSchema).min(1, 'Add at least one problem').max(100),
  }),
  z.object({ type: z.literal('file'), note: z.string().trim().max(2_000).optional(), kind: z.string().optional() }),
  z.object({
    type: z.literal('link'),
    url: zHttpUrl,
    note: z.string().trim().max(2_000).optional(),
  }),
]);
export type ContentBodyInput = z.infer<typeof contentBodySchema>;

const optionalId = (prefix: IdPrefix) => id(prefix).nullable().optional();

export const itemMetaSchema = z.object({
  title: z.string().trim().min(1, 'Give it a title').max(200, 'Keep the title under 200 characters'),
  description: z.string().trim().max(2_000).nullable().optional(),
  classId: optionalId('cls'),
  subjectId: optionalId('sub'),
  chapterId: optionalId('chp'),
  folderId: optionalId('fld'),
  topicIds: z.array(id('top')).max(30).default([]),
  difficulty: zDifficulty.nullable().optional(),
  status: z.enum(['draft', 'ready']).default('ready'),
});

export const createItemSchema = itemMetaSchema.extend({
  body: contentBodySchema,
  /** Uploaded file (type `file`): a confirmed `files` row. */
  fileId: optionalId('fil'),
});
export type CreateItemInput = z.input<typeof createItemSchema>;

export const updateItemSchema = createItemSchema.extend({ itemId: zItemId });
export type UpdateItemInput = z.input<typeof updateItemSchema>;

export const itemIdSchema = z.object({ itemId: zItemId });

export const moveItemsSchema = z.object({
  itemIds: z.array(zItemId).min(1).max(200),
  subjectId: optionalId('sub'),
  chapterId: optionalId('chp'),
  topicIds: z.array(id('top')).max(30).default([]),
});

export const deleteItemsSchema = z.object({ itemIds: z.array(zItemId).min(1).max(200) });

const zDate = z.coerce.date();

export const shareSchema = z
  .object({
    itemIds: z.array(zItemId).min(1, 'Pick something to share').max(100),
    batchIds: z.array(id('bat')).max(50).default([]),
    studentIds: z.array(id('stu')).max(500).default([]),
    opensAt: zDate.nullable().optional(),
    dueAt: zDate.nullable().optional(),
    message: z.string().trim().max(1_000).nullable().optional(),
    classId: optionalId('cls'),
  })
  .superRefine((v, ctx) => {
    if (v.batchIds.length + v.studentIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['batchIds'], message: 'Pick a batch or at least one student' });
    }
    if (v.opensAt && v.dueAt && v.dueAt <= v.opensAt) {
      ctx.addIssue({ code: 'custom', path: ['dueAt'], message: 'The close date must be after the open date' });
    }
  });
export type ShareInput = z.input<typeof shareSchema>;

export const unshareSchema = z.object({ shareId: id('shr') });

export const libraryFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  type: z.string().optional(),
  batch: z.string().optional(),
  cls: z.string().optional(),
  status: z.enum(['all', 'draft', 'shared', 'notshared']).optional(),
  difficulty: z.enum(['all', 'easy', 'medium', 'hard', 'none']).optional(),
  source: z.enum(['all', 'ai', 'upload', 'manual']).optional(),
  node: z.string().optional(),
  sort: z.enum(['new', 'old', 'title', 'used']).optional(),
  view: z.enum(['grid', 'list']).optional(),
});

export const progressSchema = z.object({ itemId: zItemId, status: z.enum(['opened', 'done']) });
