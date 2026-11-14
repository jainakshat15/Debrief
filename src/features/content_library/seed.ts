import { contentItems, contentProgress, contentShares, type ContentBody } from '@/db/schema';
import type { FeatureSeed, SeedWorld } from '@/lib/seed/types';

/**
 * Demo content (non-quiz) for the prototype's story: Priya's DSA material for DSA Batch 7 (graphs and trees), with
 * some of it shared and opened/finished by Aarav and Sneha, plus one item in Elena's Grade 10-A. Quizzes are seeded by
 * the quizzes module.
 */

type Level = 'easy' | 'medium' | 'hard';

interface SeedItem {
  key: string;
  type: 'notes' | 'flashcards' | 'practice' | 'cheatsheet' | 'case_study' | 'link';
  title: string;
  source: 'ai' | 'manual';
  status: 'draft' | 'ready';
  difficulty: Level | null;
  classKey?: string;
  chapterKey: string;
  topicNames: string[];
  body: ContentBody;
  shareTo?: { batchKey: string; dueInDays?: number; message?: string };
  progress?: { student: string; status: 'opened' | 'done' }[];
  daysAgo: number;
}

const DSA: SeedItem[] = [
  {
    key: 'graphs-notes',
    type: 'notes',
    title: 'Graph traversals: BFS, DFS and the visited set',
    source: 'ai',
    status: 'ready',
    difficulty: 'medium',
    classKey: 'graphs-1',
    chapterKey: 'graphs',
    topicNames: ['BFS and the visited set', 'DFS and its uses'],
    daysAgo: 3,
    body: {
      type: 'notes',
      sections: [
        {
          heading: 'Breadth-first search',
          body: 'BFS explores a graph **level by level** using a queue.\n\n1. Push the start node and mark it visited.\n2. Pop a node, look at each neighbour.\n3. Push every neighbour you have not visited yet, and mark it.\n\nOn an unweighted graph, BFS finds the **shortest path in edges**.',
        },
        {
          heading: 'Why the visited set matters',
          body: 'Without a visited set, a cycle such as `A → B → C → A` makes BFS loop forever. Mark a node **when you push it**, not when you pop it — otherwise the same node can sit in the queue many times.',
        },
        {
          heading: 'Depth-first search',
          body: 'DFS goes as deep as it can before backtracking (recursion or an explicit stack). Uses:\n\n- detecting cycles\n- topological sort\n- finding connected components',
        },
        {
          heading: 'Complexity',
          body: '| Algorithm | Time | Extra space |\n|---|---|---|\n| BFS | O(V + E) | O(V) |\n| DFS | O(V + E) | O(V) |',
        },
      ],
    },
    shareTo: { batchKey: 'dsa7', dueInDays: 2, message: 'Read this before Thursday’s clinic.' },
    progress: [
      { student: 'aarav', status: 'done' },
      { student: 'sneha', status: 'opened' },
      { student: 'kabir', status: 'done' },
    ],
  },
  {
    key: 'graphs-cards',
    type: 'flashcards',
    title: 'Graph terms to know',
    source: 'ai',
    status: 'ready',
    difficulty: 'easy',
    classKey: 'graphs-1',
    chapterKey: 'graphs',
    topicNames: ['Graph representation', 'BFS and the visited set', 'Dijkstra shortest path'],
    daysAgo: 3,
    body: {
      type: 'flashcards',
      cards: [
        { front: 'Adjacency list', back: 'For each node, a list of its neighbours. O(V + E) space.' },
        {
          front: 'Adjacency matrix',
          back: 'A V × V grid; cell (i, j) is 1 when there is an edge. O(V²) space.',
        },
        { front: 'Visited set', back: 'Nodes already discovered, so BFS/DFS never process a node twice.' },
        { front: 'Relaxation', back: 'Dijkstra’s step: if dist[u] + w < dist[v], update dist[v].' },
        {
          front: 'Why no negative edges in Dijkstra?',
          back: 'A settled node could later get a cheaper path, which Dijkstra never revisits.',
        },
        {
          front: 'Topological order',
          back: 'An order of a DAG’s nodes where every edge goes from earlier to later.',
        },
      ],
    },
    shareTo: { batchKey: 'dsa7' },
    progress: [
      { student: 'aarav', status: 'done' },
      { student: 'sneha', status: 'done' },
    ],
  },
  {
    key: 'dijkstra-practice',
    type: 'practice',
    title: 'Dijkstra practice set',
    source: 'manual',
    status: 'ready',
    difficulty: 'hard',
    classKey: 'graphs-1',
    chapterKey: 'graphs',
    topicNames: ['Dijkstra shortest path'],
    daysAgo: 2,
    body: {
      type: 'practice',
      problems: [
        {
          prompt:
            'Run Dijkstra from **A** on: A–B (4), A–C (1), C–B (2), B–D (1), C–D (5). Write the final distances.',
          hint: 'Start with C — it is the cheapest neighbour of A.',
          solution: 'A = 0, C = 1, B = 3 (via C), D = 4 (via B).',
        },
        {
          prompt: 'Why does Dijkstra use a min-heap? What is the running time with one?',
          hint: 'Which node do we settle next?',
          solution:
            'We always settle the closest unsettled node; a min-heap gives it in O(log V). Total O((V + E) log V).',
        },
        {
          prompt: 'Give a 3-node graph with a negative edge where Dijkstra returns a wrong distance.',
          solution: 'A→B (2), A→C (3), C→B (−2). Dijkstra settles B at 2, but the true distance is 1.',
        },
      ],
    },
    shareTo: { batchKey: 'dsa7', dueInDays: 1 },
    progress: [{ student: 'sneha', status: 'opened' }],
  },
  {
    key: 'trees-cheatsheet',
    type: 'cheatsheet',
    title: 'Binary trees cheat sheet',
    source: 'ai',
    status: 'ready',
    difficulty: 'medium',
    classKey: 'trees-1',
    chapterKey: 'trees',
    topicNames: ['Binary trees', 'Tree traversals', 'BST operations'],
    daysAgo: 14,
    body: {
      type: 'cheatsheet',
      sections: [
        {
          heading: 'Traversals',
          body: '- **Inorder** (L, root, R): sorted order in a BST\n- **Preorder** (root, L, R): copy a tree\n- **Postorder** (L, R, root): delete a tree',
        },
        {
          heading: 'BST operations',
          body: '| Operation | Average | Worst |\n|---|---|---|\n| Search | O(log n) | O(n) |\n| Insert | O(log n) | O(n) |\n| Delete | O(log n) | O(n) |',
        },
        {
          heading: 'Common mistakes',
          body: '- Forgetting the base case `if (node == null) return`\n- Deleting a node with two children without using the inorder successor',
        },
      ],
    },
    shareTo: { batchKey: 'dsa7' },
    progress: [
      { student: 'aarav', status: 'done' },
      { student: 'sneha', status: 'done' },
      { student: 'kabir', status: 'opened' },
    ],
  },
  {
    key: 'visualgo',
    type: 'link',
    title: 'VisuAlgo: watch BFS and DFS step by step',
    source: 'manual',
    status: 'ready',
    difficulty: null,
    chapterKey: 'graphs',
    topicNames: ['BFS and the visited set', 'DFS and its uses'],
    daysAgo: 5,
    body: {
      type: 'link',
      url: 'https://visualgo.net/en/dfsbfs',
      note: 'Try the “BFS” button on the sample graph, then predict the order yourself.',
    },
  },
  {
    key: 'bellman-draft',
    type: 'notes',
    title: 'Bellman-Ford and negative cycles (draft)',
    source: 'ai',
    status: 'draft',
    difficulty: 'hard',
    classKey: 'graphs-2',
    chapterKey: 'graphs',
    topicNames: ['Bellman-Ford and negative cycles'],
    daysAgo: 0,
    body: {
      type: 'notes',
      sections: [
        {
          heading: 'The idea',
          body: 'Relax **every edge** V − 1 times. After that, any edge that can still be relaxed proves a negative cycle.',
        },
        {
          heading: 'Running time',
          body: 'O(V · E) — slower than Dijkstra, but it works with negative edges.',
        },
      ],
    },
  },
  {
    key: 'interview-case',
    type: 'case_study',
    title: 'Case study: routing delivery riders across Bengaluru',
    source: 'ai',
    status: 'ready',
    difficulty: 'medium',
    chapterKey: 'graphs',
    topicNames: ['Dijkstra shortest path'],
    daysAgo: 6,
    body: {
      type: 'case_study',
      sections: [
        {
          heading: 'Background',
          body: 'A food delivery app models the city as a graph: junctions are nodes, roads are edges weighted by travel time.',
        },
        {
          heading: 'The problem',
          body: 'At 8 pm, travel times change every few minutes. The team must pick a rider and a route within 200 ms.',
        },
        {
          heading: 'Questions to think through',
          body: '1. Why is Dijkstra a good fit here?\n2. What breaks if some edges get *negative* weights (e.g. a bonus for a road)?\n3. How would you avoid recomputing everything when one road gets slower?',
        },
      ],
    },
  },
];

function topicIdsFor(world: SeedWorld, subjectKey: string, chapterKey: string, names: string[]) {
  const subject = world.subjects.find((s) => s.key === subjectKey);
  const chapter = subject?.chapters.find((c) => c.key === chapterKey);
  return {
    subjectId: subject?.subjectId ?? null,
    chapterId: chapter?.chapterId ?? null,
    topicIds: chapter?.topics.filter((t) => names.includes(t.name)).map((t) => t.topicId) ?? [],
  };
}

export const seed: FeatureSeed = async ({ db, world, log }) => {
  const priya = world.teachers.find((t) => t.key === 'priya');
  const elena = world.teachers.find((t) => t.key === 'elena');
  const dsa7 = world.batches.find((b) => b.key === 'dsa7');
  if (!priya || !dsa7) {
    log('content_library: Priya or DSA Batch 7 missing, skipped');
    return;
  }
  const day = 86_400_000;
  let items = 0;
  let shares = 0;
  for (const s of DSA) {
    const refs = topicIdsFor(world, 'dsa', s.chapterKey, s.topicNames);
    const cls = s.classKey ? world.classes.find((c) => c.key === s.classKey) : undefined;
    const createdAt = new Date(world.now.getTime() - s.daysAgo * day);
    const [row] = await db
      .insert(contentItems)
      .values({
        orgId: dsa7.orgId,
        ownerId: priya.userId,
        type: s.type,
        source: s.source,
        status: s.status,
        title: s.title,
        classId: cls?.classId ?? null,
        phase: cls ? (cls.startsAt > world.now ? 'pre' : 'post') : null,
        ...refs,
        difficulty: s.difficulty,
        body: s.body,
        generation:
          s.source === 'ai'
            ? { history: [], state: 'done', progress: 100, model: 'seed', tier: 'standard' }
            : null,
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: contentItems.id });
    if (!row) continue;
    items += 1;
    if (s.shareTo) {
      const batch = world.batches.find((b) => b.key === s.shareTo?.batchKey);
      if (batch) {
        await db.insert(contentShares).values({
          orgId: batch.orgId,
          contentItemId: row.id,
          audienceKind: 'batch',
          batchId: batch.batchId,
          classId: cls?.classId ?? null,
          sharedById: priya.userId,
          message: s.shareTo.message ?? null,
          dueAt:
            s.shareTo.dueInDays !== undefined
              ? new Date(world.now.getTime() + s.shareTo.dueInDays * day)
              : null,
          createdAt,
        });
        shares += 1;
      }
    }
    for (const p of s.progress ?? []) {
      const studentId = world.students.find((x) => x.key === p.student)?.rosterIds[dsa7.orgId];
      if (!studentId) continue;
      await db.insert(contentProgress).values({
        orgId: dsa7.orgId,
        contentItemId: row.id,
        studentId,
        status: p.status,
        openedAt: new Date(createdAt.getTime() + day / 4),
        doneAt: p.status === 'done' ? new Date(createdAt.getTime() + day / 2) : null,
      });
    }
  }

  // Elena's Grade 10-A: notes on claims and evidence, shared with the batch.
  const g10a = world.batches.find((b) => b.key === 'g10a');
  if (elena && g10a) {
    const refs = topicIdsFor(world, 'english', 'argument', ['Clear claim', 'Strong evidence']);
    const essay = world.classes.find((c) => c.key === 'essay-1');
    const [row] = await db
      .insert(contentItems)
      .values({
        orgId: g10a.orgId,
        ownerId: elena.userId,
        type: 'notes',
        source: 'ai',
        status: 'ready',
        title: 'Writing a clear claim, with evidence',
        classId: essay?.classId ?? null,
        phase: 'post',
        ...refs,
        difficulty: 'easy',
        body: {
          type: 'notes',
          sections: [
            {
              heading: 'A clear claim',
              body: 'One sentence that takes a side and can be argued: *“School uniforms should be optional.”*',
            },
            {
              heading: 'Strong evidence',
              body: '- facts and numbers from a named source\n- an expert’s view\n- a short, relevant example',
            },
          ],
        },
        generation: { history: [], state: 'done', progress: 100 },
      })
      .returning({ id: contentItems.id });
    if (row) {
      items += 1;
      await db.insert(contentShares).values({
        orgId: g10a.orgId,
        contentItemId: row.id,
        audienceKind: 'batch',
        batchId: g10a.batchId,
        classId: essay?.classId ?? null,
        sharedById: elena.userId,
      });
      shares += 1;
      const riya = world.students.find((x) => x.key === 'riya')?.rosterIds[g10a.orgId];
      if (riya) {
        await db.insert(contentProgress).values({
          orgId: g10a.orgId,
          contentItemId: row.id,
          studentId: riya,
          status: 'opened',
          openedAt: world.now,
        });
      }
    }
  }
  log(`content_library: ${items} items, ${shares} shares`);
};
