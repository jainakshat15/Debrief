import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { fillFromChapterSchema, schedulePlanSchema } from './schemas';
import { proposePlan, savePlan, schedulePlan } from './server/service';

/** Assistant tools of `planner`: create a draft plan from a chapter, then schedule it (both confirmed first). */

const createPlan = defineAssistantTool({
  name: 'planner_create_plan',
  feature: 'planner',
  kind: 'action',
  description:
    'Creates a draft plan for a batch: one class per topic of a chapter on the given weekdays (0 = Sunday) from a start date, skipping days off. Nothing is scheduled yet.',
  input: fillFromChapterSchema.extend({ name: z.string().trim().min(1).max(120) }),
  summarize: (i) => `Create the draft plan “${i.name}” from ${i.startDate}`,
  async run(input, ctx) {
    const { name, ...rest } = input;
    const proposed = await proposePlan(ctx, rest);
    const plan = await savePlan(ctx, { name, rows: proposed.rows });
    const blocked = proposed.checks.filter((c) => !c.ready).length;
    return { planId: plan.id, rows: plan.rows.length, needAttention: blocked, link: `/teach/planner?plan=${plan.id}` };
  },
});

const schedule = defineAssistantTool({
  name: 'planner_schedule_plan',
  feature: 'planner',
  kind: 'action',
  description: 'Schedules the ready rows of a saved plan as real classes and sends invites. Rows with clashes are skipped.',
  input: schedulePlanSchema,
  summarize: () => 'Schedule every ready class in the plan and send invites',
  async run(input, ctx) {
    return schedulePlan(ctx, input);
  },
});

export const assistantTools: readonly AssistantTool[] = [createPlan, schedule];
