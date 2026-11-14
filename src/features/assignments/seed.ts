import { assignmentAudiences, assignments, grades, submissions } from '@/db/schema';
import type { FeatureSeed, SeedWorld } from '@/lib/seed/types';
import { applyLatePenalty } from './policy';

/**
 * Demo assignments for Priya's DSA Batch 7 (BrightPath) and Elena's Grade 10-A: one with work to grade, one past
 * due with missing work, a closed one with low marks (Rohan, Diya fall behind), a draft and an essay.
 */
const DAY = 86_400_000;

type SubSpec = {
  student: string;
  /** 'submitted' | 'graded' | 'late' (submitted late) | 'late-graded' */
  state: 'submitted' | 'graded' | 'late' | 'late-graded';
  daysAgo: number;
  score?: number;
  text?: string;
  feedback?: string;
};

interface Spec {
  key: string;
  teacher: 'priya' | 'elena';
  batch: string;
  classKey?: string;
  title: string;
  instructions: string;
  dueInDays: number | null;
  marks: number;
  status: 'draft' | 'published' | 'closed';
  allowLate?: boolean;
  latePenaltyPct?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  topics?: string[];
  subs: SubSpec[];
}

const SPECS: Spec[] = [
  {
    key: 'dijkstra',
    teacher: 'priya',
    batch: 'dsa7',
    classKey: 'graphs-1',
    title: 'Implement Dijkstra with a heap',
    instructions:
      'Based on “Graphs Deep-Dive”. Implement Dijkstra’s shortest path using a binary heap.\n\nTasks\n1. Read the graph as an adjacency list.\n2. Return the distance to every node from the source.\n3. Explain the time complexity in two or three lines.\n\nSubmit\n• Your code (file or pasted)\n• The explanation\n\nMarking • Correctness 60% · Explanation 30% · Clarity 10%',
    dueInDays: 2,
    marks: 20,
    status: 'published',
    allowLate: true,
    latePenaltyPct: 10,
    difficulty: 'medium',
    topics: ['Dijkstra shortest path'],
    subs: [
      { student: 'aarav', state: 'submitted', daysAgo: 1, text: 'Used heapq with (dist, node) pairs. O((V+E) log V).' },
      {
        student: 'sneha',
        state: 'graded',
        daysAgo: 1,
        score: 18,
        text: 'Priority queue with lazy deletion; complexity O(E log V).',
        feedback: 'Clean code and a clear explanation. Next time, handle unreachable nodes explicitly.',
      },
      { student: 'kabir', state: 'submitted', daysAgo: 0, text: 'Dijkstra with a min-heap. Works on the sample graph.' },
    ],
  },
  {
    key: 'bfs-grid',
    teacher: 'priya',
    batch: 'dsa7',
    classKey: 'graphs-1',
    title: 'BFS on a grid: shortest path in a maze',
    instructions: 'Find the shortest path from S to E in a grid maze using BFS. Explain why the visited set matters.',
    dueInDays: -2,
    marks: 10,
    status: 'published',
    difficulty: 'easy',
    topics: ['BFS and the visited set'],
    subs: [
      { student: 'sneha', state: 'graded', daysAgo: 3, score: 9, text: 'BFS from S, mark visited on enqueue.', feedback: 'Spot on.' },
      { student: 'aarav', state: 'graded', daysAgo: 3, score: 7, text: 'BFS with a queue.', feedback: 'Correct, but explain the visited set.' },
      { student: 'vikram', state: 'submitted', daysAgo: 2, text: 'Queue-based BFS; the visited set stops loops.' },
      { student: 'kabir', state: 'late-graded', daysAgo: 1, score: 8, text: 'BFS, sorry it is late.', feedback: 'Good. 10% late penalty applied.' },
    ],
  },
  {
    key: 'trees',
    teacher: 'priya',
    batch: 'dsa7',
    classKey: 'trees-1',
    title: 'Trees recap worksheet',
    instructions: 'Answer the 10 questions on binary trees and BST operations.',
    dueInDays: -10,
    marks: 10,
    status: 'closed',
    difficulty: 'medium',
    topics: ['Binary trees', 'BST operations'],
    subs: [
      { student: 'sneha', state: 'graded', daysAgo: 11, score: 9, feedback: 'Excellent.' },
      { student: 'aarav', state: 'graded', daysAgo: 11, score: 8, feedback: 'Good work.' },
      { student: 'kabir', state: 'graded', daysAgo: 11, score: 7, feedback: 'Review deletion in a BST.' },
      { student: 'rohan', state: 'graded', daysAgo: 11, score: 3, feedback: 'Let’s go over traversals together.' },
      { student: 'diya', state: 'graded', daysAgo: 11, score: 4, feedback: 'Re-read the BST notes and try again.' },
      { student: 'ananya', state: 'graded', daysAgo: 11, score: 8, feedback: 'Well done.' },
    ],
  },
  {
    key: 'dp-warmup',
    teacher: 'priya',
    batch: 'dsa7',
    title: 'DP warm-up: climbing stairs',
    instructions: 'Solve climbing stairs with memoization and with tabulation. Compare both.',
    dueInDays: 9,
    marks: 10,
    status: 'draft',
    difficulty: 'easy',
    subs: [],
  },
  {
    key: 'essay',
    teacher: 'elena',
    batch: 'g10a',
    classKey: 'essay-1',
    title: 'Persuasive essay: first draft',
    instructions: 'Write a 400-word persuasive essay. State a clear claim and back it with two pieces of evidence.',
    dueInDays: 4,
    marks: 20,
    status: 'published',
    subs: [{ student: 'riya', state: 'submitted', daysAgo: 0, text: 'School should start at 9:30. Evidence: …' }],
  },
];

function topicIdsOf(world: SeedWorld, names: readonly string[]): string[] {
  const all = world.subjects.flatMap((s) => s.chapters.flatMap((c) => c.topics));
  return all.filter((t) => names.includes(t.name)).map((t) => t.topicId);
}

export const seed: FeatureSeed = async ({ db, world, log }) => {
  const now = world.now.getTime();
  let count = 0;
  for (const spec of SPECS) {
    const teacher = world.teachers.find((t) => t.key === spec.teacher);
    const batch = world.batches.find((b) => b.key === spec.batch);
    if (!teacher || !batch) continue;
    const cls = spec.classKey ? world.classes.find((c) => c.key === spec.classKey) : undefined;
    const dueAt = spec.dueInDays === null ? null : new Date(now + spec.dueInDays * DAY);
    const createdAt = new Date(now - 14 * DAY);
    const [a] = await db
      .insert(assignments)
      .values({
        orgId: batch.orgId,
        teacherId: teacher.userId,
        title: spec.title,
        instructions: spec.instructions,
        classId: cls?.classId ?? null,
        topicIds: topicIdsOf(world, spec.topics ?? []),
        difficulty: spec.difficulty ?? null,
        marks: spec.marks,
        dueAt,
        allowLate: spec.allowLate ?? true,
        latePenaltyPct: spec.latePenaltyPct ?? 10,
        lateUntil: dueAt ? new Date(dueAt.getTime() + 3 * DAY) : null,
        remindAt: dueAt && spec.status === 'published' ? new Date(dueAt.getTime() - DAY) : null,
        status: spec.status,
        publishedAt: spec.status === 'draft' ? null : createdAt,
        createdAt,
      })
      .returning({ id: assignments.id });
    if (!a) continue;
    await db
      .insert(assignmentAudiences)
      .values({ orgId: batch.orgId, assignmentId: a.id, audienceKind: 'batch', batchId: batch.batchId });
    for (const sub of spec.subs) {
      const studentId = world.students.find((s) => s.key === sub.student)?.rosterIds[batch.orgId];
      if (!studentId) continue;
      const late = sub.state === 'late' || sub.state === 'late-graded';
      const graded = sub.state === 'graded' || sub.state === 'late-graded';
      const submittedAt = new Date(now - sub.daysAgo * DAY);
      const penaltyPct = late ? (spec.latePenaltyPct ?? 10) : 0;
      const score = graded && sub.score !== undefined ? applyLatePenalty(sub.score, penaltyPct, spec.marks) : null;
      const [row] = await db
        .insert(submissions)
        .values({
          orgId: batch.orgId,
          assignmentId: a.id,
          studentId,
          status: graded ? 'graded' : 'submitted',
          text: sub.text ?? 'See my answers.',
          openedAt: submittedAt,
          submittedAt,
          late,
          attempts: 1,
          penaltyPct,
          rawScore: graded ? (sub.score ?? null) : null,
          score,
          feedback: sub.feedback ?? null,
          gradedAt: graded ? new Date(submittedAt.getTime() + DAY / 2) : null,
          gradedById: graded ? teacher.userId : null,
        })
        .returning({ id: submissions.id });
      if (row && graded && score !== null) {
        await db.insert(grades).values({
          orgId: batch.orgId,
          studentId,
          teacherId: teacher.userId,
          source: 'assignment',
          sourceId: row.id,
          title: spec.title,
          classId: cls?.classId ?? null,
          topicIds: topicIdsOf(world, spec.topics ?? []),
          score,
          maxScore: spec.marks,
          gradedAt: new Date(submittedAt.getTime() + DAY / 2),
        });
      }
    }
    count++;
  }
  log(`${count} assignments with submissions and grades`);
};
