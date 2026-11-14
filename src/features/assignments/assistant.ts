import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { zId } from '@/lib/validation';
import { assignmentInput } from './schemas';
import { gradeSubmission, gradingQueue } from './server/grading';
import {
  extendDeadline,
  getAssignmentDetail,
  listAssignments,
  remindStudents,
  saveAssignment,
  shareAssignment,
} from './server/teacher';

/** Assistant tools of `assignments`: read tools run immediately; action tools run after the teacher confirms. */

const whatNeedsGrading = defineAssistantTool({
  name: 'assignments_work_to_grade',
  feature: 'assignments',
  kind: 'read',
  description: 'Lists work waiting for the teacher’s marks (assignments and written quiz answers), oldest first.',
  input: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
  run: async ({ limit }, ctx) =>
    (await gradingQueue(ctx)).slice(0, limit).map((q) => ({
      kind: q.kind,
      title: q.title,
      student: q.studentName,
      submittedAt: q.submittedAt?.toISOString() ?? null,
      late: q.late,
      regrade: q.regrade,
      submissionId: q.kind === 'submission' ? q.id : null,
    })),
});

const assignmentStatus = defineAssistantTool({
  name: 'assignments_status',
  feature: 'assignments',
  kind: 'read',
  description:
    'Assignment status. Without an id: every assignment with counts (handed in, to grade, missing, graded). With an id: per-student state.',
  input: z.object({ assignmentId: zId('asg').optional() }),
  run: async ({ assignmentId }, ctx) => {
    if (!assignmentId) {
      return (await listAssignments(ctx)).map((r) => ({
        id: r.assignment.id,
        title: r.assignment.title,
        status: r.assignment.status,
        dueAt: r.assignment.dueAt?.toISOString() ?? null,
        audience: r.audienceLabels,
        counts: r.counts,
      }));
    }
    const d = await getAssignmentDetail(ctx, assignmentId);
    return {
      title: d.assignment.title,
      status: d.assignment.status,
      counts: d.counts,
      students: d.rows.map((r) => ({ studentId: r.student.id, name: r.student.name, state: r.state, score: r.submission?.score ?? null })),
    };
  },
});

const createAssignment = defineAssistantTool({
  name: 'assignments_create',
  feature: 'assignments',
  kind: 'action',
  description: 'Creates an assignment as a draft (share=false) or shares it with the chosen batches/students straight away.',
  input: z.object({ share: z.boolean().default(false), fields: assignmentInput }),
  summarize: (i) => `${i.share ? 'Create and share' : 'Create draft'} “${i.fields.title}” (${i.fields.marks} marks)`,
  run: async (input, ctx) => saveAssignment(ctx, input),
});

const share = defineAssistantTool({
  name: 'assignments_share',
  feature: 'assignments',
  kind: 'action',
  description: 'Shares a draft assignment with its students and notifies them.',
  input: z.object({ assignmentId: zId('asg') }),
  summarize: () => 'Share the assignment with its students',
  run: async ({ assignmentId }, ctx) => shareAssignment(ctx, assignmentId),
});

const remind = defineAssistantTool({
  name: 'assignments_remind_missing',
  feature: 'assignments',
  kind: 'action',
  description: 'Sends a reminder to every student who hasn’t handed in the assignment yet.',
  input: z.object({ assignmentId: zId('asg') }),
  summarize: () => 'Remind students who haven’t handed in',
  run: async ({ assignmentId }, ctx) => remindStudents(ctx, assignmentId),
});

const extend = defineAssistantTool({
  name: 'assignments_extend_deadline',
  feature: 'assignments',
  kind: 'action',
  description: 'Gives one student a later due date for an assignment (ISO date-time).',
  input: z.object({ assignmentId: zId('asg'), studentId: zId('stu'), dueAt: z.iso.datetime({ offset: true }) }),
  summarize: (i) => `Extend the deadline to ${i.dueAt}`,
  run: async (i, ctx) => {
    await extendDeadline(ctx, { assignmentId: i.assignmentId, studentId: i.studentId, dueAt: new Date(i.dueAt) });
    return { extended: true };
  },
});

const grade = defineAssistantTool({
  name: 'assignments_grade',
  feature: 'assignments',
  kind: 'action',
  description: 'Grades one submission with marks and feedback. The student is notified.',
  input: z.object({
    submissionId: zId('smb'),
    score: z.number().min(0),
    feedback: z.string().max(10_000).default(''),
  }),
  summarize: (i) => `Give ${i.score} marks${i.feedback ? ' with feedback' : ''}`,
  run: async (i, ctx) => gradeSubmission(ctx, { ...i, rubricScores: null }),
});

export const assistantTools: readonly AssistantTool[] = [
  whatNeedsGrading,
  assignmentStatus,
  createAssignment,
  share,
  remind,
  extend,
  grade,
];
