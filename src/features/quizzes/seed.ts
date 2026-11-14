import {
  contentItems,
  contentShares,
  grades,
  quizAttempts,
  quizQuestions,
  quizzes,
  type QuizAnswer,
} from '@/db/schema';
import { newId } from '@/lib/ids';
import type { FeatureSeed, SeedWorld } from '@/lib/seed/types';
import { percentOf, scoreAttempt, type GivenAnswer, type GradableQuestion } from './lib/grading';
import { attemptOrder } from './lib/shuffle';
import {
  normalizeQuestion,
  type QuestionInput,
  type QuizSettingsInput,
  questionSchema,
  quizSettingsSchema,
} from './schemas';

/**
 * Demo quizzes (prototype story): Priya's "Graphs check-in" (open, timed, shared with DSA Batch 7), "Trees warm-up"
 * (closed, with finished attempts by Aarav, Sneha and Kabir — Sneha's long answer waits in "Work to grade"), and
 * Elena's "Claims and evidence check" for Grade 10-A.
 */

const DAY = 86_400_000;
const RANK = { easy: 1, medium: 2, hard: 3 } as const;

/** Overall level from the average rank (same rule as the difficulty feature; kept local so the seed stays server-only). */
function overallLevel(qs: readonly { difficulty?: string | null }[]): 'easy' | 'medium' | 'hard' | null {
  const ranks = qs.flatMap((q) =>
    q.difficulty === 'easy' || q.difficulty === 'medium' || q.difficulty === 'hard'
      ? [RANK[q.difficulty]]
      : [],
  );
  if (!ranks.length) return null;
  const avg = ranks.reduce((a, b) => a + b, 0) / ranks.length;
  return avg < 1.6 ? 'easy' : avg > 2.4 ? 'hard' : 'medium';
}

interface SeedQuestion extends QuestionInput {
  topic?: string;
}

interface SeedQuiz {
  key: string;
  teacher: 'priya' | 'elena';
  batchKey: string;
  subjectKey: string;
  chapterKey: string;
  classKey?: string;
  title: string;
  instructions: string;
  settings: QuizSettingsInput;
  closed: boolean;
  dueInDays: number | null;
  daysAgo: number;
  questions: SeedQuestion[];
  /** student key → answers by question index. */
  attempts?: {
    student: string;
    daysAgo: number;
    answers: Record<number, { selected?: number[]; text?: string }>;
    graded?: Record<number, number>;
  }[];
}

const QUIZZES: SeedQuiz[] = [
  {
    key: 'graphs-check',
    teacher: 'priya',
    batchKey: 'dsa7',
    subjectKey: 'dsa',
    chapterKey: 'graphs',
    classKey: 'graphs-1',
    title: 'Graphs check-in',
    instructions: 'Closed book. Work it out on paper first, then answer. You have 10 minutes.',
    settings: {
      timerMode: 'quiz',
      quizMinutes: 10,
      shuffleOptions: true,
      attemptsAllowed: 2,
      showResults: 'immediately',
      passMarkPct: 50,
    },
    closed: false,
    dueInDays: 3,
    daysAgo: 2,
    questions: [
      {
        kind: 'single',
        topic: 'BFS and the visited set',
        prompt: 'Which data structure does BFS use to decide which node to visit next?',
        options: ['Stack', 'Queue', 'Min-heap', 'Hash map'],
        correctIndexes: [1],
        marks: 1,
        difficulty: 'easy',
        explanation: 'BFS visits nodes level by level, first in first out, so it uses a queue.',
      },
      {
        kind: 'true_false',
        topic: 'BFS and the visited set',
        prompt: 'True or false: without a visited set, BFS can loop forever on a graph with a cycle.',
        correctIndexes: [0],
        marks: 1,
        difficulty: 'easy',
        explanation:
          'True. A cycle lets BFS reach a node again and again unless it remembers what it has seen.',
      },
      {
        kind: 'multi',
        topic: 'DFS and its uses',
        prompt: 'Which of these can DFS be used for? Pick every correct answer.',
        options: [
          'Detecting a cycle',
          'Topological sort',
          'Shortest path in a weighted graph',
          'Finding connected components',
        ],
        correctIndexes: [0, 1, 3],
        marks: 2,
        difficulty: 'medium',
        explanation:
          'DFS finds cycles, components and a topological order. Weighted shortest paths need Dijkstra or Bellman-Ford.',
      },
      {
        kind: 'short',
        topic: 'BFS and the visited set',
        prompt: 'What do we call the set BFS uses to avoid visiting a node twice?',
        acceptedAnswers: ['visited set', 'visited', 'seen set'],
        marks: 1,
        difficulty: 'easy',
        explanation: 'The visited set (sometimes called the seen set).',
      },
      {
        kind: 'single',
        topic: 'Dijkstra shortest path',
        prompt: 'With a binary heap, what is the running time of Dijkstra’s algorithm?',
        options: ['O(V + E)', 'O((V + E) log V)', 'O(V · E)', 'O(V²)'],
        correctIndexes: [1],
        marks: 1,
        difficulty: 'medium',
        explanation: 'Each edge can push into the heap: O((V + E) log V).',
      },
      {
        kind: 'numeric',
        topic: 'Dijkstra shortest path',
        prompt: 'Edges A–B = 4, A–C = 1, C–B = 2. What is the shortest distance from A to B?',
        numericAnswer: 3,
        tolerance: 0,
        marks: 1,
        difficulty: 'medium',
        explanation: 'A → C → B costs 1 + 2 = 3, cheaper than the direct edge of 4.',
      },
      {
        kind: 'true_false',
        topic: 'Dijkstra shortest path',
        prompt: 'True or false: Dijkstra’s algorithm works correctly with negative edge weights.',
        correctIndexes: [1],
        marks: 1,
        difficulty: 'hard',
        explanation:
          'False. A node already settled could later be reached more cheaply through a negative edge.',
      },
      {
        kind: 'long',
        topic: 'DFS and its uses',
        prompt: 'Explain, in your own words, when you would choose BFS over DFS. Give one example problem.',
        marks: 4,
        difficulty: 'hard',
        explanation:
          'BFS when you need the fewest edges (unweighted shortest path, e.g. minimum moves in a maze); DFS for exhaustive search, cycles or ordering.',
      },
    ],
    attempts: [
      {
        student: 'aarav',
        daysAgo: 1,
        answers: {
          0: { selected: [1] },
          1: { selected: [0] },
          2: { selected: [0, 1, 3] },
          3: { text: 'visited' },
          4: { selected: [1] },
          5: { text: '3' },
          6: { selected: [1] },
          7: {
            text: 'BFS finds the fewest steps, like the minimum number of moves for a knight on a chessboard. DFS is better when you need to explore everything, like finding cycles.',
          },
        },
        graded: { 7: 4 },
      },
    ],
  },
  {
    key: 'trees-warmup',
    teacher: 'priya',
    batchKey: 'dsa7',
    subjectKey: 'dsa',
    chapterKey: 'trees',
    classKey: 'trees-1',
    title: 'Trees warm-up',
    instructions: 'Five quick questions on binary trees and BSTs.',
    settings: { timerMode: 'question', perQuestionSec: 45, attemptsAllowed: 1, showResults: 'after_due' },
    closed: true,
    dueInDays: -7,
    daysAgo: 13,
    questions: [
      {
        kind: 'single',
        topic: 'Binary trees',
        prompt: 'How many children can a node in a binary tree have at most?',
        options: ['1', '2', '3', 'Any number'],
        correctIndexes: [1],
        marks: 1,
        difficulty: 'easy',
        explanation: 'Binary means at most two: a left and a right child.',
      },
      {
        kind: 'true_false',
        topic: 'BST operations',
        prompt: 'True or false: an in-order traversal of a BST visits keys in sorted order.',
        correctIndexes: [0],
        marks: 1,
        difficulty: 'easy',
        explanation: 'True. Left subtree, node, right subtree gives ascending order.',
      },
      {
        kind: 'numeric',
        topic: 'Binary trees',
        prompt: 'How many nodes does a perfect binary tree of height 3 have? (A single node has height 0.)',
        numericAnswer: 15,
        tolerance: 0,
        marks: 1,
        difficulty: 'medium',
        explanation: '2^(h+1) − 1 = 15.',
      },
      {
        kind: 'short',
        topic: 'BST operations',
        prompt: 'In a BST, where is the smallest key? Answer in one word: leftmost or rightmost.',
        acceptedAnswers: ['leftmost', 'left most'],
        marks: 1,
        difficulty: 'medium',
        explanation: 'Keep going left from the root: the leftmost node holds the smallest key.',
      },
      {
        kind: 'long',
        topic: 'BST operations',
        prompt: 'Describe how to delete a node with two children from a BST.',
        marks: 3,
        difficulty: 'hard',
        explanation:
          'Replace it with its in-order successor (smallest in the right subtree) or predecessor, then delete that node.',
      },
    ],
    attempts: [
      {
        student: 'aarav',
        daysAgo: 12,
        answers: {
          0: { selected: [1] },
          1: { selected: [0] },
          2: { text: '15' },
          3: { text: 'Leftmost' },
          4: {
            text: 'Swap it with the in-order successor and delete the successor, which has at most one child.',
          },
        },
        graded: { 4: 3 },
      },
      {
        student: 'sneha',
        daysAgo: 12,
        answers: {
          0: { selected: [1] },
          1: { selected: [0] },
          2: { text: '14' },
          3: { text: 'leftmost' },
          4: {
            text: 'Find the smallest node in the right subtree, copy its value into the node, then remove that smallest node.',
          },
        },
      },
      {
        student: 'kabir',
        daysAgo: 11,
        answers: {
          0: { selected: [1] },
          1: { selected: [1] },
          2: { text: '7' },
          3: { text: 'rightmost' },
          4: { text: '' },
        },
      },
    ],
  },
  {
    key: 'claims-check',
    teacher: 'elena',
    batchKey: 'g10a',
    subjectKey: 'english',
    chapterKey: 'argument',
    classKey: 'essay-1',
    title: 'Claims and evidence check',
    instructions: 'Read each question carefully. No time limit.',
    settings: { timerMode: 'none', attemptsAllowed: 0, showResults: 'immediately' },
    closed: false,
    dueInDays: 5,
    daysAgo: 4,
    questions: [
      {
        kind: 'single',
        topic: 'Clear claim',
        prompt: 'Which sentence is a clear, arguable claim?',
        options: [
          'Phones exist.',
          'Schools should ban phones during lessons because they reduce focus.',
          'Some people like phones.',
          'This essay is about phones.',
        ],
        correctIndexes: [1],
        marks: 1,
        difficulty: 'easy',
        explanation: 'A claim takes a position someone could disagree with, and says why.',
      },
      {
        kind: 'multi',
        topic: 'Strong evidence',
        prompt: 'Which of these are strong evidence for an essay? Pick every correct answer.',
        options: [
          'A statistic from a published study',
          '“Everyone knows this”',
          'A quote from an expert',
          'A personal guess',
        ],
        correctIndexes: [0, 2],
        marks: 2,
        difficulty: 'medium',
        explanation: 'Evidence should be checkable: data and expert sources.',
      },
      {
        kind: 'long',
        topic: 'Strong evidence',
        prompt: 'Write two sentences that support the claim “Homework should be optional” with evidence.',
        marks: 3,
        difficulty: 'hard',
        explanation: 'Look for a claim-linked fact or study and an explanation of how it supports the claim.',
      },
    ],
    attempts: [
      {
        student: 'riya',
        daysAgo: 1,
        answers: {
          0: { selected: [1] },
          1: { selected: [0, 2] },
          2: {
            text: 'A 2019 study found students with optional homework slept an hour more. Better sleep improves focus in class, so optional homework can help learning.',
          },
        },
      },
    ],
  },
];

function topicId(world: SeedWorld, subjectKey: string, chapterKey: string, name: string | undefined) {
  if (!name) return null;
  const chapter = world.subjects
    .find((s) => s.key === subjectKey)
    ?.chapters.find((c) => c.key === chapterKey);
  return chapter?.topics.find((t) => t.name === name)?.topicId ?? null;
}

export const seed: FeatureSeed = async ({ db, world, log }) => {
  let made = 0;
  for (const spec of QUIZZES) {
    const teacher = world.teachers.find((t) => t.key === spec.teacher);
    const batch = world.batches.find((b) => b.key === spec.batchKey);
    const subject = world.subjects.find((s) => s.key === spec.subjectKey && s.ownerId === teacher?.userId);
    const chapter = subject?.chapters.find((c) => c.key === spec.chapterKey);
    if (!teacher || !batch || !subject || !chapter) continue;
    const orgId = batch.orgId;
    const cls = spec.classKey ? world.classes.find((c) => c.key === spec.classKey) : undefined;
    const createdAt = new Date(world.now.getTime() - spec.daysAgo * DAY);
    const settings = quizSettingsSchema.parse(spec.settings);
    const questions = spec.questions.map((q) =>
      normalizeQuestion(
        questionSchema.parse({ ...q, topicId: topicId(world, spec.subjectKey, spec.chapterKey, q.topic) }),
      ),
    );
    const topicIds = [...new Set(questions.flatMap((q) => (q.topicId ? [q.topicId] : [])))];

    const [item] = await db
      .insert(contentItems)
      .values({
        orgId,
        ownerId: teacher.userId,
        type: 'quiz',
        source: 'manual',
        status: 'ready',
        title: spec.title,
        description: spec.instructions,
        classId: cls?.classId ?? null,
        phase: cls ? 'post' : null,
        subjectId: subject.subjectId,
        chapterId: chapter.chapterId,
        topicIds,
        difficulty: overallLevel(questions),
        body: { type: 'quiz' },
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: contentItems.id, title: contentItems.title });
    if (!item) continue;
    const closedAt = spec.closed ? new Date(world.now.getTime() + (spec.dueInDays ?? -1) * DAY) : null;
    const [quiz] = await db
      .insert(quizzes)
      .values({
        orgId,
        contentItemId: item.id,
        ...settings,
        passMarkPct: settings.passMarkPct ?? null,
        instructions: spec.instructions,
        closedAt,
      })
      .returning({ id: quizzes.id });
    if (!quiz) continue;
    const rows = await db
      .insert(quizQuestions)
      .values(
        questions.map((q, position) => ({
          orgId,
          quizId: quiz.id,
          position,
          kind: q.kind,
          prompt: q.prompt,
          options: q.options,
          correctIndexes: q.correctIndexes,
          acceptedAnswers: q.acceptedAnswers,
          numericAnswer: q.numericAnswer ?? null,
          tolerance: q.tolerance,
          marks: q.marks,
          explanation: q.explanation ?? null,
          difficulty: q.difficulty ?? null,
          topicId: q.topicId ?? null,
        })),
      )
      .returning();
    const [share] = await db
      .insert(contentShares)
      .values({
        orgId,
        contentItemId: item.id,
        audienceKind: 'batch',
        batchId: batch.batchId,
        classId: cls?.classId ?? null,
        sharedById: teacher.userId,
        message: spec.key === 'graphs-check' ? 'Quick check on BFS, DFS and Dijkstra before Thursday.' : null,
        dueAt: spec.dueInDays === null ? null : new Date(world.now.getTime() + spec.dueInDays * DAY),
        createdAt,
      })
      .returning({ id: contentShares.id });

    const gradable: GradableQuestion[] = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      options: r.options,
      correctIndexes: r.correctIndexes,
      acceptedAnswers: r.acceptedAnswers,
      numericAnswer: r.numericAnswer,
      tolerance: r.tolerance,
      marks: r.marks,
      difficulty: r.difficulty,
    }));
    const best = new Map<string, { score: number; maxScore: number; at: Date }>();
    for (const a of spec.attempts ?? []) {
      const studentId = world.students.find((s) => s.key === a.student)?.rosterIds[orgId];
      if (!studentId) continue;
      const attemptId = newId('qat');
      const startedAt = new Date(world.now.getTime() - a.daysAgo * DAY);
      const usedSec = 240 + a.student.length * 37;
      const submittedAt = new Date(startedAt.getTime() + usedSec * 1000);
      const { questionOrder, optionOrders } = attemptOrder(
        rows.map((r) => ({ id: r.id, kind: r.kind, optionCount: r.options.length })),
        {
          shuffleQuestions: settings.shuffleQuestions,
          shuffleOptions: settings.shuffleOptions,
          seed: attemptId,
        },
      );
      const given: GivenAnswer[] = rows.flatMap((r, i) => {
        const ans = a.answers[i];
        return ans ? [{ questionId: r.id, ...ans }] : [];
      });
      let scored = scoreAttempt(gradable, given);
      const graded = a.graded ?? {};
      if (Object.keys(graded).length) {
        const answers = scored.answers.map((x) => {
          const idx = rows.findIndex((r) => r.id === x.questionId);
          const earned = graded[idx];
          return earned !== undefined && x.pending
            ? { ...x, earned, pending: false, feedback: 'Clear and correct.' }
            : x;
        });
        scored = scoreAttempt(gradable, answers);
      }
      const pct = percentOf(scored.score, scored.maxScore);
      const passMark = settings.passMarkPct ?? null;
      await db.insert(quizAttempts).values({
        id: attemptId,
        orgId,
        quizId: quiz.id,
        contentItemId: item.id,
        shareId: share?.id ?? null,
        studentId,
        attemptNo: 1,
        status: 'submitted',
        startedAt,
        submittedAt,
        usedSec,
        answers: scored.answers as QuizAnswer[],
        score: scored.score,
        maxScore: scored.maxScore,
        correctCount: scored.correctCount,
        questionCount: scored.questionCount,
        byDifficulty: scored.byDifficulty,
        deadlineAt:
          settings.timerMode === 'quiz'
            ? new Date(startedAt.getTime() + settings.quizMinutes * 60_000)
            : null,
        questionOrder,
        optionOrders,
        currentIndex: questionOrder.length,
        currentStartedAt: startedAt,
        needsGrading: scored.needsGrading,
        gradedAt: scored.needsGrading ? null : submittedAt,
        gradedById: scored.needsGrading ? null : teacher.userId,
        passed: scored.needsGrading || passMark === null || pct === null ? null : pct >= passMark,
      });
      if (!scored.needsGrading)
        best.set(studentId, { score: scored.score, maxScore: scored.maxScore, at: submittedAt });
    }
    for (const [studentId, b] of best) {
      await db.insert(grades).values({
        orgId,
        studentId,
        teacherId: teacher.userId,
        source: 'quiz',
        sourceId: item.id,
        title: item.title,
        classId: cls?.classId ?? null,
        topicIds,
        score: b.score,
        maxScore: b.maxScore,
        gradedAt: b.at,
      });
    }
    made += 1;
  }
  log(`${made} quizzes with attempts`);
};
