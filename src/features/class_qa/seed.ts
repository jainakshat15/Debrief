import { eq } from 'drizzle-orm';
import { classQuestionReplies, classQuestions, transcriptComments, transcriptSegments } from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';

/**
 * Demo questions on the Graphs class (prototype story): Aarav asked about the heap's log factor and Priya answered
 * (shared with the class); Sneha's question about the visited check is waiting for a reply; Kabir asked privately.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const cls = world.classes.find((c) => c.key === 'graphs-1');
  const priya = world.teachers.find((t) => t.key === 'priya');
  if (!cls || !priya) return;
  const student = (key: string) => world.students.find((s) => s.key === key);
  const hour = 3600_000;
  const base = cls.startsAt.getTime() + 2 * hour;
  const items: { key: string; at: number; text: string; ago: number; reply: string | null; isPublic: boolean }[] = [
    {
      key: 'aarav',
      at: 2480,
      text: 'Why does the min-heap give O((V + E) log V)? I didn’t follow where the log comes from.',
      ago: 0,
      reply: 'Each push and pop on the heap costs log V, and we do about V + E of them. I’ll draw it out on Thursday.',
      isPublic: true,
    },
    { key: 'sneha', at: 905, text: 'If I mark visited on enqueue, do I still need to check visited when I dequeue?', ago: 2, reply: null, isPublic: false },
    { key: 'kabir', at: 1480, text: 'Is reverse finishing order always a valid topological order, even with several sources?', ago: 4, reply: null, isPublic: false },
  ];
  let n = 0;
  for (const it of items) {
    const s = student(it.key);
    const sid = s?.rosterIds[cls.orgId];
    if (!s || !sid) continue;
    const createdAt = new Date(base + it.ago * hour);
    const [q] = await db
      .insert(classQuestions)
      .values({
        orgId: cls.orgId,
        classId: cls.classId,
        studentId: sid,
        authorId: s.userId,
        atSeconds: it.at,
        text: it.text,
        status: it.reply ? 'answered' : 'open',
        visibleToClass: it.isPublic,
        answeredAt: it.reply ? new Date(createdAt.getTime() + 2 * hour) : null,
        createdAt,
      })
      .returning({ id: classQuestions.id });
    if (q && it.reply) {
      await db.insert(classQuestionReplies).values({ orgId: cls.orgId, questionId: q.id, authorId: priya.userId, body: it.reply, accepted: true, createdAt: new Date(createdAt.getTime() + 2 * hour) });
    }
    n++;
  }
  log(`${n} questions about moments in the Graphs class`);

  // Transcript comment threads (shared with the class): Priya flags the visited-set bug, Kabir replies; Sneha asks for
  // a negative-edge example and Priya answers.
  const lines = await db
    .select({ id: transcriptSegments.id, startSec: transcriptSegments.startSec })
    .from(transcriptSegments)
    .where(eq(transcriptSegments.classId, cls.classId));
  const lineAt = (t: number) => lines.find((l) => Math.round(l.startSec) === t);
  const threads: { t: number; posts: { by: string; text: string; ago: number }[] }[] = [
    {
      t: 610,
      posts: [
        { by: 'priya', text: 'This bug cost marks in last year’s mid-term. Re-read this part before Thursday.', ago: 3 },
        { by: 'kabir', text: 'I had exactly this in the lab: my BFS pushed the same node four times.', ago: 4 },
      ],
    },
    {
      t: 2700,
      posts: [
        { by: 'sneha', text: 'Is there a small example where Dijkstra goes wrong with a negative edge?', ago: 5 },
        { by: 'priya', text: 'Try A→B 2, A→C 5, C→B −4 by hand. Dijkstra finalises B at 2, but A→C→B costs 1.', ago: 6 },
      ],
    },
  ];
  let c = 0;
  for (const th of threads) {
    const line = lineAt(th.t);
    if (!line) continue;
    for (const p of th.posts) {
      const teacher = p.by === 'priya';
      const s = teacher ? null : student(p.by);
      if (!teacher && !s?.rosterIds[cls.orgId]) continue;
      await db.insert(transcriptComments).values({
        orgId: cls.orgId,
        classId: cls.classId,
        segmentId: line.id,
        atSec: line.startSec,
        authorId: teacher ? priya.userId : (s?.userId ?? null),
        authorRole: teacher ? 'teacher' : 'student',
        studentId: teacher ? null : (s?.rosterIds[cls.orgId] ?? null),
        body: p.text,
        createdAt: new Date(base + p.ago * hour),
      });
      c++;
    }
  }
  log(`${c} comments on the Graphs class transcript`);
};
