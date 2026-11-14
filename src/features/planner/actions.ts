'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { checkRowsSchema, fillFromChapterSchema, holidaySchema, savePlanSchema, schedulePlanSchema } from './schemas';
import {
  addHoliday,
  archivePlan,
  checkPlanRows,
  getPlan,
  proposePlan,
  removeHoliday,
  savePlan,
  schedulePlan,
} from './server/service';
import type { PlanRow } from './types';

export const fillFromChapterAction = defineAction({
  name: 'planner.fillFromChapter',
  feature: 'planner',
  auth: 'teacher',
  input: fillFromChapterSchema,
  handler: async (input, ctx) => {
    const r = await proposePlan(ctx, input);
    return { rows: r.rows, checks: r.checks };
  },
});

export const checkPlanRowsAction = defineAction({
  name: 'planner.checkRows',
  feature: 'planner',
  auth: 'teacher',
  input: checkRowsSchema,
  handler: async (input, ctx) => checkPlanRows(ctx, input.rows as PlanRow[]),
});

export const savePlanAction = defineAction({
  name: 'planner.savePlan',
  feature: 'planner',
  auth: 'teacher',
  input: savePlanSchema,
  handler: async (input, ctx) => savePlan(ctx, input),
});

export const schedulePlanAction = defineAction({
  name: 'planner.schedulePlan',
  feature: 'planner',
  auth: 'teacher',
  input: schedulePlanSchema,
  handler: async (input, ctx) => {
    const r = await schedulePlan(ctx, input);
    refresh();
    return { ...r, plan: await getPlan(ctx, input.planId) };
  },
});

export const archivePlanAction = defineAction({
  name: 'planner.archivePlan',
  feature: 'planner',
  auth: 'teacher',
  input: z.object({ planId: z.string().min(1) }),
  handler: async (input, ctx) => {
    const r = await archivePlan(ctx, input.planId);
    refresh();
    return r;
  },
});

export const addHolidayAction = defineAction({
  name: 'planner.addHoliday',
  feature: 'planner',
  auth: 'teacher',
  input: holidaySchema,
  handler: async (input, ctx) => {
    const r = await addHoliday(ctx, input);
    refresh();
    return r;
  },
});

export const removeHolidayAction = defineAction({
  name: 'planner.removeHoliday',
  feature: 'planner',
  auth: 'teacher',
  input: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  handler: async (input, ctx) => {
    const r = await removeHoliday(ctx, input.date);
    refresh();
    return r;
  },
});
