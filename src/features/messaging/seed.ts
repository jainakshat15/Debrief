import { conversationMembers, conversations, messages } from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';
import { directKeyFor } from './server/rules';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * Demo conversations for Priya's DSA Batch 7 (as in the prototype): Sneha's BFS question, the batch chat, Aarav's
 * question about a moment in the recording, a revision group and a class chat. Older than 12 h = read by everyone.
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  const priya = world.teachers.find((t) => t.key === 'priya');
  const dsa7 = world.batches.find((b) => b.key === 'dsa7');
  const st = (key: string) => world.students.find((s) => s.key === key);
  const sneha = st('sneha');
  const aarav = st('aarav');
  const kabir = st('kabir');
  if (!priya || !dsa7 || !sneha?.userId || !aarav?.userId || !kabir?.userId) {
    log('messaging: core world incomplete, skipped');
    return;
  }
  const orgId = dsa7.orgId;
  const now = world.now.getTime();
  const readyClass = world.classes.find((c) => c.teacherId === priya.userId && c.status === 'ready');

  type Msg = { by: string; text: string; ago: number; moment?: { classId: string; at: number } };
  const make = async (
    conv: Omit<typeof conversations.$inferInsert, 'orgId' | 'teacherId'>,
    members: { userId: string; role: 'teacher' | 'student' }[],
    list: Msg[],
  ) => {
    const createdAt = new Date(now - Math.max(...list.map((m) => m.ago), 0) - HOUR);
    const last = list.reduce((a, m) => Math.min(a, m.ago), Number.POSITIVE_INFINITY);
    const [row] = await db
      .insert(conversations)
      .values({
        ...conv,
        orgId,
        teacherId: priya.userId,
        createdById: priya.userId,
        createdAt,
        lastMessageAt: Number.isFinite(last) ? new Date(now - last) : null,
      })
      .returning({ id: conversations.id });
    const id = row?.id as string;
    // Everyone has read what is older than 12 hours; authors have read their own messages.
    const readMark = new Date(now - 12 * HOUR);
    await db.insert(conversationMembers).values(
      members.map((m) => {
        const ownLatest = list.filter((x) => x.by === m.userId).reduce((a, x) => Math.min(a, x.ago), Number.POSITIVE_INFINITY);
        const own = Number.isFinite(ownLatest) ? new Date(now - ownLatest) : null;
        return {
          conversationId: id,
          userId: m.userId,
          orgId,
          role: m.role,
          joinedAt: createdAt,
          lastReadAt: own && own > readMark ? own : readMark,
        };
      }),
    );
    if (list.length) {
      await db.insert(messages).values(
        list.map((m) => ({
          orgId,
          conversationId: id,
          authorId: m.by,
          body: m.text,
          createdAt: new Date(now - m.ago),
          momentClassId: m.moment?.classId ?? null,
          atSeconds: m.moment?.at ?? null,
        })),
      );
    }
    return id;
  };

  const T = { userId: priya.userId, role: 'teacher' as const };
  const S = (userId: string) => ({ userId, role: 'student' as const });

  await make({ kind: 'direct', directKey: directKeyFor(priya.userId, sneha.userId) }, [T, S(sneha.userId)], [
    { by: sneha.userId, ago: 26 * HOUR, text: 'Hi Ma’am, my BFS on the city map keeps visiting the same junction twice and never finishes. Is my visited check in the wrong place?' },
    { by: priya.userId, ago: 25 * HOUR, text: 'Mark a junction as visited when you push it onto the queue, not when you pop it. Otherwise two neighbours can both add it before it’s marked.' },
    { by: sneha.userId, ago: 3 * HOUR, text: 'That fixed it! It now finds 4 hops from Central to Harbour.' },
    { by: sneha.userId, ago: 3 * HOUR - 2 * MIN, text: 'Should I submit the DFS part today as well, or is Friday okay?' },
  ]);

  // Batch chat: members follow the batch (synced on open); seed the students with accounts.
  const batchStudents = [aarav, sneha, kabir].filter((s) => dsa7.studentKeys.includes(s.key));
  await make(
    { kind: 'batch', batchId: dsa7.batchId },
    [T, ...batchStudents.map((s) => S(s.userId as string))],
    [
      { by: priya.userId, ago: 9 * DAY, text: 'Welcome to the DSA Batch 7 chat. I’ll post announcements here, and you can ask anything that isn’t about one class.' },
      { by: priya.userId, ago: 30 * HOUR, text: 'Reminder: Graphs II (Bellman-Ford) is on Thursday at 6 PM. Please read the shortest-paths pre-read before class. It takes about 15 minutes.' },
      { by: kabir.userId, ago: 29 * HOUR, text: 'Got it, thank you!' },
      { by: aarav.userId, ago: 6 * HOUR, text: 'Will the Week 4 recording stay up until the mid-term?' },
    ],
  );

  if (readyClass) {
    await make({ kind: 'direct', directKey: directKeyFor(priya.userId, aarav.userId) }, [T, S(aarav.userId)], [
      {
        by: aarav.userId,
        ago: 2 * HOUR,
        text: 'At this point you said the heap can hold the same node twice. Don’t we need a decrease-key operation instead? Python’s heapq doesn’t have one.',
        moment: { classId: readyClass.classId, at: 1480 },
      },
    ]);
    if (readyClass.batchKeys.includes('dsa7')) {
      await make({ kind: 'class', classId: readyClass.classId }, [T, S(kabir.userId)], [
        { by: priya.userId, ago: 44 * HOUR, text: 'The summary and recording are up. Ask anything about today’s class here.' },
        { by: kabir.userId, ago: 10 * HOUR, text: 'For the practice problem, can we assume all edge weights are positive?' },
      ]);
    }
  }

  await make({ kind: 'group', name: 'Mid-term revision' }, [T, S(aarav.userId), S(sneha.userId), S(kabir.userId)], [
    { by: priya.userId, ago: 20 * HOUR, text: 'I’ve made this group for our Saturday revision sessions. First one: shortest paths, 10 AM, room 4.' },
    { by: aarav.userId, ago: 19 * HOUR, text: 'Can we also cover topological sort?' },
    { by: priya.userId, ago: 18 * HOUR, text: 'Yes, I’ll add it after Dijkstra.' },
    { by: kabir.userId, ago: 1 * HOUR, text: 'Is it still on this Saturday? I have a clash until 10:30.' },
  ]);
  log('messaging: 5 conversations for DSA Batch 7');
};
