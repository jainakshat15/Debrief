import { z } from 'zod';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { zId } from '@/lib/validation';
import { noteText } from './schemas';
import { addNote, fallingBehind, studentProfile, studentsOverview } from './server/service';

/**
 * Assistant tools of `student_insights`. Private notes are teacher-only data: the assistant runs for the teacher,
 * and no tool exposes notes to students.
 */

const whoIsFallingBehind = defineAssistantTool({
  name: 'student_insights_falling_behind',
  feature: 'student_insights',
  kind: 'read',
  description: 'Students currently flagged as falling behind, riskiest first, with the reasons.',
  input: z.object({}),
  run: async (_i, ctx) =>
    (await fallingBehind(ctx)).map((r) => ({
      studentId: r.flag.studentId,
      name: r.name,
      riskScore: r.flag.riskScore,
      reasons: r.flag.reasons.map((x) => x.text),
    })),
});

const howIsStudent = defineAssistantTool({
  name: 'student_insights_student_summary',
  feature: 'student_insights',
  kind: 'read',
  description:
    'How a student is doing: attendance, work done, marks, quiz average, weak topics and risk reasons. Find the id by name with an empty query first if needed.',
  input: z.object({ studentId: zId('stu').optional(), name: z.string().trim().max(120).optional() }),
  run: async ({ studentId, name }, ctx) => {
    let id = studentId;
    if (!id) {
      const rows = (await studentsOverview(ctx)).rows;
      const q = (name ?? '').toLowerCase();
      const matches = rows.filter((r) => r.student.name.toLowerCase().includes(q));
      if (matches.length !== 1) return { matches: matches.slice(0, 10).map((r) => ({ id: r.student.id, name: r.student.name })) };
      id = matches[0]!.student.id;
    }
    const p = await studentProfile(ctx, id);
    return {
      name: p.student.name,
      batches: p.student.batches.map((b) => b.name),
      kpis: p.kpis,
      risk: { score: p.risk.score, reasons: p.risk.reasons.map((r) => r.text), flagged: p.risk.flagged },
      weakTopics: p.topics.slice(0, 5).map((t) => ({ topic: t.name, right: t.right, total: t.total })),
      recentWork: p.workRows.slice(0, 8).map((w) => ({ title: w.title, status: w.status, score: w.score, marks: w.marks })),
    };
  },
});

const addPrivateNote = defineAssistantTool({
  name: 'student_insights_add_note',
  feature: 'student_insights',
  kind: 'action',
  description: 'Adds a private note about a student. Only the teacher can ever see it.',
  input: z.object({ studentId: zId('stu'), text: noteText }),
  summarize: (i) => `Add a private note: “${i.text.slice(0, 60)}${i.text.length > 60 ? '…' : ''}”`,
  run: async (i, ctx) => addNote(ctx, { ...i, classId: null }),
});

export const assistantTools: readonly AssistantTool[] = [whoIsFallingBehind, howIsStudent, addPrivateNote];
