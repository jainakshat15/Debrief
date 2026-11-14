/**
 * Demo transcripts for the seeded classes (BrightPath Academy story: Priya's DSA Batch 7, Elena's English class).
 * `s` = speaker key: 'host' or a seed student key. Times are seconds into the recording.
 */
export interface SeedLine {
  t: number;
  s: string;
  text: string;
}

export const SEED_TRANSCRIPTS: Record<string, { durationSec: number; lines: SeedLine[] }> = {
  'graphs-1': {
    durationSec: 3120,
    lines: [
      { t: 4, s: 'host', text: 'Good evening everyone. Today is a graphs deep-dive: breadth-first search, depth-first search, and then Dijkstra for weighted shortest paths.' },
      { t: 95, s: 'host', text: 'Quick recap: a graph is a set of nodes and edges. We store it as an adjacency list, one list of neighbours per node.' },
      { t: 240, s: 'host', text: 'BFS explores level by level using a queue. Start at the source, push it, and keep popping the front and pushing unvisited neighbours.' },
      { t: 420, s: 'aarav', text: 'Is the queue the reason BFS goes level by level?' },
      { t: 438, s: 'host', text: 'Exactly. First in, first out means every node at distance one is processed before anything at distance two.' },
      { t: 610, s: 'host', text: 'Now the visited set. The classic bug is marking a node visited when you pop it instead of when you push it.' },
      { t: 760, s: 'host', text: 'If you mark on pop, the same node can be added to the queue many times and BFS stops being linear in V plus E.' },
      { t: 905, s: 'sneha', text: 'If I mark visited on enqueue, do I still need to check visited when I dequeue?' },
      { t: 921, s: 'host', text: 'No. Once you mark on enqueue, every node enters the queue exactly once, so the check on dequeue is redundant.' },
      { t: 1010, s: 'host', text: 'On an unweighted graph BFS also gives shortest paths in number of edges. Keep a distance array and set dist of the neighbour to dist of the node plus one.' },
      { t: 1090, s: 'host', text: 'Let us move to DFS. Depth-first search goes as deep as possible first, using recursion or an explicit stack.' },
      { t: 1260, s: 'kabir', text: 'When would I pick DFS over BFS?' },
      { t: 1275, s: 'host', text: 'When you need to explore whole paths: cycle detection, topological sort, connected components, or backtracking problems.' },
      { t: 1480, s: 'host', text: 'Finishing times from DFS give a topological order on a directed acyclic graph. Reverse the order in which nodes finish.' },
      { t: 1700, s: 'rohan', text: 'For connected components do we run DFS from every node?' },
      { t: 1712, s: 'host', text: 'From every unvisited node. Each new DFS you start discovers exactly one component, so count how many times you start.' },
      { t: 1950, s: 'host', text: 'Watch the recursion depth in Python and Java. On a long chain of a hundred thousand nodes, switch to an explicit stack.' },
      { t: 2105, s: 'host', text: 'Now weighted edges. BFS fails when edges have different weights, so we use Dijkstra with a min-heap of distance and node.' },
      { t: 2290, s: 'host', text: 'Pop the closest node, and if its distance is outdated skip it. Otherwise relax every edge: if dist of u plus w beats dist of v, update and push.' },
      { t: 2480, s: 'aarav', text: 'Why does the min-heap give O of V plus E log V? I did not follow where the log comes from.' },
      { t: 2500, s: 'host', text: 'Each push and pop on the heap costs log V, and we do about V plus E of them. That is where the log comes from.' },
      { t: 2700, s: 'host', text: 'Dijkstra needs non-negative weights. With a negative edge a node we already finalised could get cheaper later.' },
      { t: 2890, s: 'diya', text: 'So for negative edges we need a different algorithm?' },
      { t: 2902, s: 'host', text: 'Yes, Bellman-Ford, which is our next class. It also detects negative cycles.' },
      { t: 3010, s: 'host', text: 'For practice tonight: implement BFS and Dijkstra on the city map problem and compare the paths they find.' },
    ],
  },
  'trees-1': {
    durationSec: 3600,
    lines: [
      { t: 6, s: 'host', text: 'Welcome back. Today we start trees: binary trees first, then binary search trees and their operations.' },
      { t: 180, s: 'host', text: 'A binary tree node has a value and at most two children. The height is the longest path from the root down to a leaf.' },
      { t: 520, s: 'host', text: 'Traversals: in-order visits left, node, right. Pre-order is node first; post-order is node last.' },
      { t: 840, s: 'sneha', text: 'Which traversal prints a binary search tree in sorted order?' },
      { t: 852, s: 'host', text: 'In-order. Because everything on the left is smaller and everything on the right is bigger.' },
      { t: 1500, s: 'host', text: 'Binary search trees keep left smaller than the node and right bigger. Search walks down one side each step.' },
      { t: 2100, s: 'host', text: 'Insertion follows the same path as search and adds the new node where the walk falls off the tree.' },
      { t: 2600, s: 'kabir', text: 'What happens if we insert sorted numbers one by one?' },
      { t: 2615, s: 'host', text: 'The tree becomes a linked list and every operation is O of n. Balanced trees fix that, which we will see later.' },
      { t: 3050, s: 'host', text: 'Deletion has three cases: a leaf, one child, or two children where you swap in the in-order successor.' },
      { t: 3400, s: 'host', text: 'Homework: implement insert, search and delete, and test delete on all three cases.' },
    ],
  },
  'doubt-graphs': {
    durationSec: 2400,
    lines: [
      { t: 5, s: 'host', text: 'This is our doubt session on graph traversals. Bring up anything from Tuesday.' },
      { t: 60, s: 'vikram', text: 'My BFS gives the right answer but times out on big graphs.' },
      { t: 75, s: 'host', text: 'Show me where you mark visited. If it is after popping from the queue, nodes get pushed many times.' },
      { t: 400, s: 'host', text: 'Move the visited mark to the moment you push. Then each node enters the queue once and you are linear again.' },
      { t: 900, s: 'aarav', text: 'Can DFS find the shortest path if I keep the minimum?' },
      { t: 915, s: 'host', text: 'Not efficiently. DFS can explore a long path first. For unweighted shortest paths use BFS.' },
      { t: 1500, s: 'host', text: 'Let us trace DFS on the example graph and write down discovery and finishing times together.' },
      { t: 2100, s: 'sneha', text: 'Is iterative DFS exactly the same order as recursive DFS?' },
      { t: 2112, s: 'host', text: 'Close, but the neighbour order flips unless you push neighbours in reverse. Both are valid DFS orders.' },
      { t: 2300, s: 'host', text: 'Before next class, retry the city map problem with the visited fix and time both versions.' },
    ],
  },
  'essay-1': {
    durationSec: 3000,
    lines: [
      { t: 3, s: 'host', text: "Let's begin. Today is about writing a clear claim and backing it with strong evidence." },
      { t: 300, s: 'host', text: 'A claim is one sentence that takes a position someone could disagree with.' },
      { t: 640, s: 'riya', text: 'Can a claim be a question, like should schools ban phones?' },
      { t: 655, s: 'host', text: 'A question is a topic, not a claim. Turn it into a position: schools should ban phones in class.' },
      { t: 1500, s: 'host', text: 'Evidence has to be specific: a number, a study, an example, or a quote from an expert.' },
      { t: 1900, s: 'arjun', text: 'Is a personal story strong evidence?' },
      { t: 1915, s: 'host', text: 'It can support a point, but pair it with data so the reader trusts it is not a one-off.' },
      { t: 2800, s: 'host', text: 'For homework, write one claim and two pieces of evidence on the school uniform debate.' },
    ],
  },
};

/** Who was in each seeded meeting: [student key, joined at sec, left at sec (null = to the end)]. */
export const SEED_PRESENCE: Record<string, [string, number, number | null][]> = {
  'graphs-1': [
    ['aarav', 30, null],
    ['sneha', 60, null],
    ['kabir', 45, null],
    ['rohan', 120, null],
    ['diya', 90, 1000],
    ['vikram', 840, null],
    ['ishaan', 20, null],
  ],
  'trees-1': [
    ['aarav', 15, null],
    ['sneha', 30, null],
    ['kabir', 25, null],
    ['rohan', 600, null],
    ['diya', 40, null],
    ['vikram', 50, null],
    ['ishaan', 35, 2400],
    ['ananya', 20, null],
  ],
  'doubt-graphs': [
    ['aarav', 10, null],
    ['sneha', 20, null],
    ['vikram', 15, null],
    ['zoya', 30, 1700],
  ],
};
