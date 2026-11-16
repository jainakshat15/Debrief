import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { addDays, formatDateTime, startOfDayInZone } from '@/lib/dates';
import { cancelClassSchema, createClassSchema, rescheduleClassSchema } from './schemas';
import { getClass, listClasses, type ClassSummary } from './server/queries';
import { cancelClass, createClass, rescheduleClass } from './server/service';

/** Assistant tools of `scheduling`. Read tools run at once; actions are confirmed by the teacher first. */

function brief(c: ClassSummary, timeZone: string) {
  return {
    id: c.id,
    title: c.title,
    when: formatDateTime(c.startsAt, { timeZone }),
    durationMin: c.durationMin,
    status: c.status,
    batches: c.batches.map((b) => b.name),
    chapter: [c.subject?.name, c.chapter?.name].filter(Boolean).join(' › ') || null,
    students: c.studentCount,
    link: `/teach/classes/${c.id}`,
  };
}

const listThisWeek = defineAssistantTool({
  name: 'scheduling_list_classes',
  feature: 'scheduling',
  kind: 'read',
  description: 'Lists the teacher’s classes in a date window (default: today and the next 7 days), soonest first.',
  input: z.object({
    fromDaysAgo: z.number().int().min(0).max(365).default(0),
    days: z.number().int().min(1).max(90).default(7),
    batchId: z.string().optional(),
  }),
  async run(input, ctx) {
    const from = addDays(startOfDayInZone(new Date(), ctx.timeZone), -input.fromDaysAgo);
    const list = await listClasses(ctx, { from, to: addDays(from, input.days + input.fromDaysAgo), batchId: input.batchId });
    return { timeZone: ctx.timeZone, classes: list.map((c) => brief(c, ctx.timeZone)) };
  },
});

const findClass = defineAssistantTool({
  name: 'scheduling_find_class',
  feature: 'scheduling',
  kind: 'read',
  description: 'Finds classes by words in the title (e.g. "Dijkstra"); returns the matches with their ids.',
  input: z.object({ query: z.string().min(1).max(120) }),
  async run(input, ctx) {
    const list = await listClasses(ctx, { q: input.query, limit: 20 });
    return list.map((c) => brief(c, ctx.timeZone));
  },
});

const classDetails = defineAssistantTool({
  name: 'scheduling_get_class',
  feature: 'scheduling',
  kind: 'read',
  description: 'Details of one class by id: time, batches, planned topics, invites and replies.',
  input: z.object({ classId: z.string().min(1) }),
  async run(input, ctx) {
    const c = await getClass(ctx, input.classId);
    return {
      ...brief(c, ctx.timeZone),
      meetingUrl: c.meetingUrl,
      plannedTopics: c.plannedTopics.map((t) => t.name),
      invites: c.invites.map((i) => ({ name: i.name, status: i.status })),
    };
  },
});

const scheduleClass = defineAssistantTool({
  name: 'scheduling_schedule_class',
  feature: 'scheduling',
  kind: 'action',
  description:
    'Schedules a class (or a weekly series with repeat + recurrence) for batches and/or students at a date and time in the teacher’s time zone, and sends invites.',
  input: createClassSchema,
  summarize: (i) => `Schedule “${i.title}” on ${i.date} at ${i.time} (${i.durationMin} min)${i.repeat ? ', weekly' : ''}`,
  async run(input, ctx) {
    return createClass(ctx, input);
  },
});

const reschedule = defineAssistantTool({
  name: 'scheduling_reschedule_class',
  feature: 'scheduling',
  kind: 'action',
  description: 'Moves an upcoming class to a new date/time (teacher’s time zone) and tells the invited students.',
  input: rescheduleClassSchema,
  summarize: (i) => `Move the class to ${i.date} at ${i.time}`,
  async run(input, ctx) {
    // The tool speaks the teacher's time zone; the class may have been scheduled in another one.
    const r = await rescheduleClass(ctx, input, { timeZone: ctx.timeZone });
    return { classId: r.classId, when: formatDateTime(r.startsAt, { timeZone: ctx.timeZone }) };
  },
});

const cancel = defineAssistantTool({
  name: 'scheduling_cancel_class',
  feature: 'scheduling',
  kind: 'action',
  description: 'Cancels an upcoming class (or it and the following classes of its weekly series) and tells the students.',
  input: cancelClassSchema,
  summarize: (i) => (i.scope === 'following' ? 'Cancel this class and the following ones in the series' : 'Cancel this class'),
  async run(input, ctx) {
    return cancelClass(ctx, input);
  },
});

export const assistantTools: readonly AssistantTool[] = [listThisWeek, findClass, classDetails, scheduleClass, reschedule, cancel];
