import { studentNotes } from '@/db/schema';
import { resolveEffectiveFeatures } from '@/lib/features/engine';
import type { FeatureSeed } from '@/lib/seed/types';
import { computeFlags } from './server/flags';
import { scheduleNightly } from './server/jobs';

/** Private notes for Priya's students, the first falling-behind flags, and the nightly sweep. */
const NOTES: { teacher: 'priya' | 'elena'; student: string; text: string; pinned?: boolean; daysAgo: number }[] = [
  {
    teacher: 'priya',
    student: 'sneha',
    text: 'Strong on graphs. Ask her to explain BFS to the batch next week — she’s ready to help others.',
    pinned: true,
    daysAgo: 2,
  },
  {
    teacher: 'priya',
    student: 'rohan',
    text: 'Parent call on Monday: Rohan has exams at school until the 20th. Expect slower submissions.',
    daysAgo: 4,
  },
  { teacher: 'priya', student: 'diya', text: 'Struggled with recursion in class. Try the visual tree tracer.', daysAgo: 6 },
  { teacher: 'elena', student: 'riya', text: 'Great hook in her last essay. Push for stronger evidence.', daysAgo: 3 },
];

const DAY = 86_400_000;

export const seed: FeatureSeed = async ({ db, world, log }) => {
  for (const n of NOTES) {
    const teacher = world.teachers.find((t) => t.key === n.teacher);
    const student = world.students.find((s) => s.key === n.student);
    const orgId = n.teacher === 'priya' ? world.institute.orgId : teacher?.personalOrgId;
    const studentId = orgId ? student?.rosterIds[orgId] : undefined;
    if (!teacher || !orgId || !studentId) continue;
    await db.insert(studentNotes).values({
      orgId,
      studentId,
      authorId: teacher.userId,
      text: n.text,
      pinned: n.pinned ?? false,
      createdAt: new Date(world.now.getTime() - n.daysAgo * DAY),
    });
  }
  let flagged = 0;
  for (const b of world.batches) {
    const { effective } = await resolveEffectiveFeatures({ userId: b.teacherId, orgId: b.orgId });
    if (!effective.has('student_insights')) continue;
    const r = await computeFlags({ orgId: b.orgId, teacherId: b.teacherId, features: effective }, world.now);
    flagged += r.opened;
  }
  await scheduleNightly(world.now);
  log(`${NOTES.length} private notes, ${flagged} falling-behind flags, nightly sweep scheduled`);
};
