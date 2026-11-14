'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import {
  createSubjectSchema,
  linkBatchesSchema,
  importUploadSchema,
  proposeImportSchema,
  saveOutlineSchema,
  subjectIdSchema,
  updateSubjectSchema,
} from './schemas';
import {
  batchCoverage,
  createSubject,
  linkSubjectBatches,
  proposeSyllabusImport,
  requestImportUpload,
  saveOutline,
  setSubjectArchived,
  updateSubject,
} from './server/service';

export const createSubjectAction = defineAction({
  name: 'syllabus.createSubject',
  feature: 'syllabus',
  auth: 'teacher',
  input: createSubjectSchema,
  handler: async (input, ctx) => {
    const r = await createSubject(ctx, input);
    refresh();
    return r;
  },
});

export const updateSubjectAction = defineAction({
  name: 'syllabus.updateSubject',
  feature: 'syllabus',
  auth: 'teacher',
  input: updateSubjectSchema,
  handler: async (input, ctx) => {
    const r = await updateSubject(ctx, input);
    refresh();
    return r;
  },
});

export const archiveSubjectAction = defineAction({
  name: 'syllabus.archiveSubject',
  feature: 'syllabus',
  auth: 'teacher',
  input: subjectIdSchema.extend({ archived: z.boolean() }),
  handler: async (input, ctx) => {
    const r = await setSubjectArchived(ctx, input.subjectId, input.archived);
    refresh();
    return r;
  },
});

export const linkBatchesAction = defineAction({
  name: 'syllabus.linkBatches',
  feature: 'syllabus',
  auth: 'teacher',
  input: linkBatchesSchema,
  handler: async (input, ctx) => {
    const r = await linkSubjectBatches(ctx, input);
    refresh();
    return r;
  },
});

export const saveOutlineAction = defineAction({
  name: 'syllabus.saveOutline',
  feature: 'syllabus',
  auth: 'teacher',
  input: saveOutlineSchema,
  handler: async (input, ctx) => {
    const r = await saveOutline(ctx, input);
    refresh();
    return r;
  },
});

export const proposeImportAction = defineAction({
  name: 'syllabus.proposeImport',
  feature: 'syllabus',
  auth: 'teacher',
  input: proposeImportSchema,
  handler: async (input, ctx) => proposeSyllabusImport(ctx, input),
});

/** Presigned upload for a scanned PDF or photo the AI reads in "Import with AI". */
export const requestImportUploadAction = defineAction({
  name: 'syllabus.importUpload',
  feature: 'syllabus',
  auth: 'teacher',
  input: importUploadSchema,
  handler: async (input, ctx) => requestImportUpload(ctx, input),
});

export const batchCoverageAction = defineAction({
  name: 'syllabus.batchCoverage',
  feature: 'syllabus',
  auth: 'teacher',
  input: z.object({ batchId: z.string().min(1) }),
  handler: async (input, ctx) => batchCoverage(ctx, input.batchId),
});
