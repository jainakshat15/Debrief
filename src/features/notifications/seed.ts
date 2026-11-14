import { notifications } from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';

const HOUR = 3_600_000;

/**
 * A few realistic notifications so the bell isn't empty in the demo (Priya and Sneha). Messages notifications are
 * also produced live when people send messages.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const priya = world.teachers.find((t) => t.key === 'priya');
  const sneha = world.students.find((s) => s.key === 'sneha');
  const dsa7 = world.batches.find((b) => b.key === 'dsa7');
  if (!priya || !sneha?.userId || !dsa7) return;
  const now = world.now.getTime();
  const at = (h: number) => new Date(now - h * HOUR);
  const ready = world.classes.find((c) => c.teacherId === priya.userId && c.status === 'needs_review');
  const teacherData = { teacherId: priya.userId, audience: 'teacher' };
  const rows: (typeof notifications.$inferInsert)[] = [
    {
      userId: priya.userId,
      orgId: dsa7.orgId,
      feature: 'messaging',
      type: 'messaging.new_message',
      title: '2 new messages from Sneha Iyer',
      body: 'Sneha: “Should I submit the DFS part today as well, or is Friday okay?”',
      href: '/teach/messages',
      data: teacherData,
      createdAt: at(3),
    },
    {
      userId: priya.userId,
      orgId: dsa7.orgId,
      feature: 'summaries',
      type: 'summaries.ready_for_review',
      title: `“${ready?.title ?? 'Graphs II'}” is ready for you to review`,
      body: '7 topics found · DSA Batch 7. Answer a few quick questions so Debrief can write the summary. Students see nothing yet.',
      href: ready ? `/teach/classes/${ready.classId}` : '/teach/classes',
      data: teacherData,
      createdAt: at(5),
    },
    {
      userId: priya.userId,
      orgId: dsa7.orgId,
      feature: 'assignments',
      type: 'assignments.submitted',
      title: '3 submissions to grade: Graph traversal practice',
      body: 'Aarav, Sneha, Kabir · Assignment · waiting since yesterday',
      href: '/teach/grading',
      data: teacherData,
      createdAt: at(20),
      readAt: at(18),
    },
    {
      userId: sneha.userId,
      orgId: dsa7.orgId,
      feature: 'messaging',
      type: 'messaging.new_message',
      title: 'New message from Priya Sharma in Mid-term revision',
      body: 'Priya: “Yes, I’ll add it after Dijkstra.”',
      href: '/learn/messages',
      data: { teacherId: priya.userId, audience: 'student' },
      createdAt: at(18),
    },
  ];
  await db.insert(notifications).values(rows);
  log(`notifications: ${rows.length} demo notifications`);
};
