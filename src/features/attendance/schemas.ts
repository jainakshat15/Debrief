import { z } from 'zod';
import { ATTENDANCE_STATUSES } from '@/db/schema';
import { zId } from '@/lib/validation';

export const classRefSchema = z.object({ classId: zId('cls') });

export const setStatusSchema = z.object({
  classId: zId('cls'),
  studentId: zId('stu'),
  status: z.enum(ATTENDANCE_STATUSES),
});

export const setNoteSchema = z.object({
  classId: zId('cls'),
  studentId: zId('stu'),
  note: z.string().max(500, 'Keep the note under 500 characters'),
});

export const confirmParticipantSchema = z.object({
  classId: zId('cls'),
  participantId: zId('prt'),
  studentId: zId('stu').nullable(),
});
