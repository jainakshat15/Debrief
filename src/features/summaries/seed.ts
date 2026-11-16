import { and, eq } from 'drizzle-orm';
import {
  classActionItems,
  classConcepts,
  classMoments,
  classSummaries,
  classSummaryVersions,
  classTopics,
  topics as syllabusTopics,
} from '@/db/schema';
import type { FeatureSeed } from '@/lib/seed/types';

interface SeedTopic {
  title: string;
  start: number;
  end: number;
  syllabus?: string;
  summary: string;
  points: string[];
  examples?: string[];
  signal: 'good' | 'mixed' | 'weak';
  note: string;
  concepts?: [string, string][];
}

interface SeedSummary {
  tldr: string;
  followUps: string[];
  topics: SeedTopic[];
  moments: [number, string, string][];
  teacherTodos: string[];
  studentTodos: string[];
}

const SUMMARIES: Record<string, SeedSummary> = {
  'graphs-1': {
    tldr: 'We covered BFS with a queue and the visited-set rule (mark on enqueue), DFS and its uses (topological sort, components), and Dijkstra with a min-heap for weighted shortest paths. Next class: Bellman-Ford for negative edges.',
    followUps: ['Read the Bellman-Ford notes before Thursday.', 'Bring your city map solution with BFS and Dijkstra paths compared.'],
    topics: [
      {
        title: 'BFS and the visited set',
        start: 0,
        end: 1080,
        syllabus: 'BFS and the visited set',
        summary: 'BFS explores a graph level by level with a queue. Mark a node visited when you push it, not when you pop it, so each node enters the queue once and BFS stays O(V + E). On unweighted graphs BFS also gives shortest paths in edges.',
        points: ['A queue (first in, first out) gives level-by-level order.', 'Mark visited on enqueue to avoid duplicates.', 'dist[v] = dist[u] + 1 gives shortest paths on unweighted graphs.'],
        examples: ['Tracing BFS from node A on the six-node example graph'],
        signal: 'mixed',
        note: 'Two students asked about when to mark visited. Worth a quick recap.',
        concepts: [['Visited set', 'The nodes already discovered, so they are never added twice.'], ['Adjacency list', 'One list of neighbours per node.']],
      },
      {
        title: 'DFS and its uses',
        start: 1080,
        end: 2100,
        syllabus: 'DFS and its uses',
        summary: 'DFS goes as deep as possible first, with recursion or an explicit stack. Use it for cycle detection, topological sort (reverse finishing order on a DAG) and counting connected components.',
        points: ['Each DFS from an unvisited node finds one component.', 'Reverse finishing order is a topological order.', 'Switch to an explicit stack for very deep graphs.'],
        signal: 'good',
        note: 'Clear questions and good answers from Kabir and Rohan.',
        concepts: [['Topological sort', 'An order of a DAG’s nodes where every edge goes forward.']],
      },
      {
        title: 'Dijkstra shortest path',
        start: 2100,
        end: 3120,
        syllabus: 'Dijkstra shortest path',
        summary: 'For weighted edges, Dijkstra pops the closest node from a min-heap and relaxes its edges. It runs in O((V + E) log V) and needs non-negative weights; negative edges need Bellman-Ford.',
        points: ['Skip outdated heap entries.', 'Relax: if dist[u] + w < dist[v], update and push.', 'Negative weights break Dijkstra.'],
        examples: ['City map with road lengths'],
        signal: 'weak',
        note: 'Aarav was unsure where the log factor comes from. Draw the heap operations next class.',
        concepts: [['Relaxation', 'Improving a node’s best known distance through an edge.']],
      },
    ],
    moments: [
      [610, 'The visited-set bug', 'Marking visited on pop instead of push lets nodes enter the queue many times.'],
      [905, 'Sneha asked', 'If I mark visited on enqueue, do I still need to check on dequeue?'],
      [2480, 'Aarav asked', 'Why does the min-heap give O((V + E) log V)?'],
      [2700, 'Non-negative weights', 'Why Dijkstra fails with a negative edge.'],
    ],
    teacherTodos: ['Draw the heap operations for Dijkstra at the start of next class.', 'Check Kabir’s DFS understanding.'],
    studentTodos: ['Implement BFS and Dijkstra on the city map problem and compare the paths.'],
  },
  'trees-1': {
    tldr: 'An introduction to binary trees and traversals, then binary search trees: search, insert and the three cases of delete.',
    followUps: ['Implement insert, search and delete and test all three delete cases.'],
    topics: [
      {
        title: 'Binary trees',
        start: 0,
        end: 1500,
        syllabus: 'Binary trees',
        summary: 'A binary tree node has a value and up to two children. In-order, pre-order and post-order traversals differ in when the node is visited; in-order prints a BST in sorted order.',
        points: ['Height is the longest root-to-leaf path.', 'In-order: left, node, right.'],
        signal: 'good',
        note: 'Traversals landed well.',
      },
      {
        title: 'BST operations',
        start: 1500,
        end: 3600,
        syllabus: 'BST operations',
        summary: 'Search and insert walk down one side at each step. Inserting sorted data makes the tree a list (O(n)); delete has three cases, using the in-order successor for two children.',
        points: ['Search and insert are O(height).', 'Sorted inserts degrade to a linked list.', 'Delete: leaf, one child, two children.'],
        signal: 'mixed',
        note: 'The two-children delete case needs another example.',
      },
    ],
    moments: [[840, 'Sneha asked', 'Which traversal prints a BST in sorted order?'], [2600, 'Kabir asked', 'What happens if we insert sorted numbers?']],
    teacherTodos: [],
    studentTodos: ['Implement insert, search and delete.'],
  },
  'essay-1': {
    tldr: 'How to write a clear, arguable claim and support it with specific evidence: numbers, studies, examples and expert quotes.',
    followUps: ['Write one claim and two pieces of evidence on the school uniform debate.'],
    topics: [
      {
        title: 'Clear claim',
        start: 0,
        end: 1500,
        syllabus: 'Clear claim',
        summary: 'A claim is one sentence that takes a position someone could disagree with. A question is a topic, not a claim.',
        points: ['Take a position.', 'Turn questions into statements.'],
        signal: 'good',
        note: '',
      },
      {
        title: 'Strong evidence',
        start: 1500,
        end: 3000,
        syllabus: 'Strong evidence',
        summary: 'Evidence must be specific: a number, a study, an example or an expert quote. Personal stories help but need data alongside them.',
        points: ['Be specific.', 'Pair stories with data.'],
        signal: 'good',
        note: '',
      },
    ],
    moments: [[640, 'Riya asked', 'Can a claim be a question?']],
    teacherTodos: [],
    studentTodos: ['Write one claim and two pieces of evidence on school uniforms.'],
  },
};

/** AI topics found for the class waiting for review (doubt session). */
const DETECTED: Record<string, { title: string; start: number; end: number; syllabus?: string }[]> = {
  'doubt-graphs': [
    { title: 'BFS timeouts and the visited set', start: 0, end: 880, syllabus: 'BFS and the visited set' },
    { title: 'DFS vs BFS for shortest paths', start: 880, end: 1480, syllabus: 'DFS and its uses' },
    { title: 'Tracing DFS by hand', start: 1480, end: 2400, syllabus: 'DFS and its uses' },
  ],
};

export const seed: FeatureSeed = async ({ db, world, log }) => {
  let n = 0;
  const syllabusId = async (orgId: string, name: string | undefined) => {
    if (!name) return null;
    const [row] = await db.select({ id: syllabusTopics.id }).from(syllabusTopics).where(and(eq(syllabusTopics.orgId, orgId), eq(syllabusTopics.name, name))).limit(1);
    return row?.id ?? null;
  };
  for (const c of world.classes) {
    const s = SUMMARIES[c.key];
    const detected = DETECTED[c.key];
    if (detected) {
      await db.insert(classSummaries).values({ orgId: c.orgId, classId: c.classId, status: 'pending' });
      await db.insert(classTopics).values(
        await Promise.all(
          detected.map(async (t, i) => ({ orgId: c.orgId, classId: c.classId, title: t.title, startSec: t.start, endSec: t.end, position: i, source: 'ai' as const, topicId: await syllabusId(c.orgId, t.syllabus) })),
        ),
      );
      n++;
      continue;
    }
    if (!s || c.status !== 'ready') continue;
    const generatedAt = new Date(c.startsAt.getTime() + 90 * 60_000);
    await db.insert(classSummaries).values({
      orgId: c.orgId,
      classId: c.classId,
      status: 'ready',
      tldr: s.tldr,
      nextPrep: s.followUps,
      version: c.key === 'graphs-1' ? 2 : 1,
      model: 'anthropic/claude-sonnet-5.5',
      tier: 'standard',
      generatedAt,
      publishedAt: new Date(generatedAt.getTime() + 20 * 60_000),
    });
    const topicRows = await db
      .insert(classTopics)
      .values(
        await Promise.all(
          s.topics.map(async (t, i) => ({
            orgId: c.orgId,
            classId: c.classId,
            title: t.title,
            startSec: t.start,
            endSec: t.end,
            position: i,
            summary: t.summary,
            points: t.points,
            examples: t.examples ?? [],
            signal: t.signal,
            teacherNote: t.note || null,
            source: 'ai' as const,
            topicId: await syllabusId(c.orgId, t.syllabus),
          })),
        ),
      )
      .returning({ id: classTopics.id, startSec: classTopics.startSec, endSec: classTopics.endSec });
    const topicAt = (sec: number) => topicRows.find((t) => sec >= t.startSec && sec < t.endSec)?.id ?? null;
    const concepts = s.topics.flatMap((t, i) => (t.concepts ?? []).map(([term, definition]) => ({ orgId: c.orgId, classId: c.classId, classTopicId: topicRows[i]?.id ?? null, term, definition })));
    if (concepts.length) await db.insert(classConcepts).values(concepts);
    await db.insert(classMoments).values(
      s.moments.map(([at, title, text]) => ({ orgId: c.orgId, classId: c.classId, kind: 'key' as const, atSeconds: at, title, text, classTopicId: topicAt(at), source: 'ai' as const })),
    );
    const items = [
      ...s.teacherTodos.map((text) => ({ audience: 'teacher' as const, text })),
      ...s.studentTodos.map((text) => ({ audience: 'student' as const, text })),
    ];
    if (items.length) {
      // The first student to-do is due before the next class (shown in the student's due-date strip).
      const firstTodo = items.findIndex((it) => it.audience === 'student');
      await db.insert(classActionItems).values(
        items.map((it, i) => ({
          orgId: c.orgId,
          classId: c.classId,
          audience: it.audience,
          text: it.text,
          position: i,
          source: 'ai' as const,
          dueAt: i === firstTodo ? new Date(Date.now() + 2 * 86_400_000 + 3 * 3_600_000) : null,
        })),
      );
    }
    if (c.key === 'graphs-1') {
      await db.insert(classSummaryVersions).values({
        orgId: c.orgId,
        classId: c.classId,
        version: 1,
        reason: 'edited',
        snapshot: {
          tldr: 'We covered BFS, DFS and Dijkstra.',
          nextPrep: [],
          topics: s.topics.map((t) => ({ title: t.title, startSec: t.start, endSec: t.end, summary: t.summary, points: t.points, examples: [], signal: t.signal, teacherNote: null, topicId: null })),
          moments: [],
        },
        createdById: c.teacherId,
      });
    }
    n++;
  }
  log(`${n} class summaries (published, versions, one waiting for review)`);
};
