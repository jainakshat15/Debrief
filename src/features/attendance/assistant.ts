import 'server-only';
import { and, desc, eq, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { attendance, classes, students } from '@/db/schema';
import { defineAssistantTool, type AssistantTool } from '@/lib/ai/tools';
import { getDb } from '@/lib/db';
import { requireFeature } from '@/lib/features/engine';
import { zId } from '@/lib/validation';
import { attendanceRate } from './server/matching';
import { getTeacherAttendance, setAttendanceStatus } from './server/service';

const classAttendanceTool = defineAssistantTool({
  name: 'attendance_for_class',
  feature: 'attendance',
  kind: 'read',
  description: 'Attendance of one class: each student with status (present, late, absent, excused), minutes in class and talk time.',
  input: z.object({ classId: zId('cls') }),
  run: async ({ classId }, ctx) => {
    const data = await getTeacherAttendance(ctx, classId);
    return {
      class: data.classTitle,
      rate: data.counts.rate,
      students: data.rows.map((r) => ({ name: r.name, status: r.taken ? r.status : 'not taken', minutes: r.minutes, spoke: r.spoke })),
    };
  },
});

const studentAttendanceTool = defineAssistantTool({
  name: 'attendance_for_student',
  feature: 'attendance',
  kind: 'read',
  description: "A student's attendance across the teacher's classes (search by name). Returns the rate and recent classes.",
  input: z.object({ studentName: z.string().min(2).max(100) }),
  run: async ({ studentName }, ctx) => {
    requireFeature(ctx, 'attendance');
    const rows = await getDb()
      .select({ name: students.name, title: classes.title, startsAt: classes.startsAt, status: attendance.status })
      .from(attendance)
      .innerJoin(students, eq(students.id, attendance.studentId))
      .innerJoin(classes, eq(classes.id, attendance.classId))
      .where(and(eq(attendance.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId), ilike(students.name, `%${studentName.replace(/[%_\\]/g, '')}%`)))
      .orderBy(desc(classes.startsAt))
      .limit(40);
    const counts = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const r of rows) counts[r.status] += 1;
    return {
      ...attendanceRate(counts),
      classes: rows.slice(0, 10).map((r) => ({ student: r.name, class: r.title, date: r.startsAt.toISOString(), status: r.status })),
    };
  },
});

const markTool = defineAssistantTool({
  name: 'attendance_mark',
  feature: 'attendance',
  kind: 'action',
  description: 'Marks one student present, late, absent or excused for a class (shows as "Set by you").',
  input: z.object({ classId: zId('cls'), studentId: zId('stu'), status: z.enum(['present', 'late', 'absent', 'excused']) }),
  summarize: (i) => `Mark the student ${i.status} for this class`,
  run: async (input, ctx) => setAttendanceStatus(ctx, input),
});

export const assistantTools: readonly AssistantTool[] = [classAttendanceTool, studentAttendanceTool, markTool];
