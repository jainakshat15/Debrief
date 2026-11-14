import { z } from 'zod';

/** Zod schemas shared by the syllabus editor (client) and actions (server). */

const name = (what: string) => z.string().trim().min(1, `Give the ${what} a name.`).max(160, 'Keep it under 160 characters.');

export const outlineTopicSchema = z.object({ id: z.string().min(1).optional(), name: name('topic') });
export const outlineChapterSchema = z.object({
  id: z.string().min(1).optional(),
  name: name('chapter'),
  topics: z.array(outlineTopicSchema).max(200),
});

export const createSubjectSchema = z.object({
  name: name('subject'),
  description: z.string().trim().max(1000).optional(),
  batchIds: z.array(z.string().min(1)).max(50).default([]),
});

export const updateSubjectSchema = z.object({
  subjectId: z.string().min(1),
  name: name('subject'),
  description: z.string().trim().max(1000).optional(),
});

export const subjectIdSchema = z.object({ subjectId: z.string().min(1) });

export const linkBatchesSchema = z.object({
  subjectId: z.string().min(1),
  batchIds: z.array(z.string().min(1)).max(50),
});

export const saveOutlineSchema = z.object({
  subjectId: z.string().min(1),
  chapters: z.array(outlineChapterSchema).max(100),
});
export type SaveOutlineInput = z.input<typeof saveOutlineSchema>;

export const IMPORT_SOURCES = ['text', 'file', 'subject'] as const;

export const proposeImportSchema = z
  .object({
    subjectId: z.string().min(1).optional(),
    /** For a new subject, or to draft from the subject name alone. */
    subjectName: z.string().trim().max(160).optional(),
    source: z.enum(IMPORT_SOURCES).default('text'),
    text: z.string().trim().max(40_000, 'That is too long. Paste up to about 40,000 characters.').default(''),
    /** Exam or board, to help the AI draft from the subject name ("JEE Main", "CBSE Class 10"). */
    notes: z.string().trim().max(500).optional(),
    /** `source: 'file'` with a scanned PDF or a photo: the uploaded file the AI reads (see requestImportUploadAction). */
    fileId: z.string().min(1).optional(),
  })
  .refine((v) => v.source === 'subject' || v.text.length >= 20 || (v.source === 'file' && !!v.fileId), {
    message: 'Paste the syllabus text (at least a few lines) or upload a file.',
    path: ['text'],
  })
  .refine((v) => v.subjectId || v.subjectName, { message: 'Pick or name a subject.', path: ['subjectName'] });
export type ProposeImportInput = z.input<typeof proposeImportSchema>;

/** Upload slot for a scanned PDF or photo the AI reads during import. */
export const importUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});
export type ImportUploadInput = z.input<typeof importUploadSchema>;

/** What the AI returns (also validates the model's JSON). */
export const aiOutlineSchema = z.object({
  subjectName: z.string().min(1).max(160).describe('The subject this syllabus is for'),
  chapters: z
    .array(
      z.object({
        name: z.string().min(1).max(160).describe('Chapter or unit name, without numbering'),
        topics: z.array(z.string().min(1).max(160)).max(60).describe('Topic names in teaching order, without numbering'),
      }),
    )
    .max(60),
});
export type AiOutline = z.infer<typeof aiOutlineSchema>;
