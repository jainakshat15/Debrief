import { describe, expect, it } from 'vitest';
import { chunkTranscript, formatLine, transcriptLength } from './chunking';
import { draftSummary, draftTopics, matchSyllabusTopic } from './heuristics';

const seg = (i: number, text = `line number ${i} with some words in it`) => ({ startSec: i * 10, endSec: i * 10 + 9, speaker: i % 3 ? 'Aarav' : 'Priya', text });

describe('transcript chunking', () => {
  it('keeps short transcripts in one chunk', () => {
    const segments = Array.from({ length: 10 }, (_, i) => seg(i));
    const chunks = chunkTranscript(segments);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ index: 0, startSec: 0, endSec: 99 });
  });

  it('splits long transcripts under the size limit with overlapping lines', () => {
    const segments = Array.from({ length: 400 }, (_, i) => seg(i));
    const max = 4000;
    const chunks = chunkTranscript(segments, { maxChars: max, overlapLines: 2 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(max);
    // overlap: the last two lines of a chunk start the next one
    const first = chunks[0]?.text.split('\n') ?? [];
    const second = chunks[1]?.text.split('\n') ?? [];
    expect(second.slice(0, 2)).toEqual(first.slice(-2));
    // every line is covered
    const all = new Set(chunks.flatMap((c) => c.text.split('\n')));
    expect(all.size).toBe(400);
    expect(chunks[chunks.length - 1]?.endSec).toBe(3999);
  });

  it('never loops on a single line longer than the limit', () => {
    const segments = [seg(0, 'x'.repeat(5000)), seg(1)];
    const chunks = chunkTranscript(segments, { maxChars: 1000, overlapLines: 3 });
    expect(chunks.length).toBe(2);
  });

  it('formats lines with clock and seconds for citations', () => {
    expect(formatLine({ startSec: 754.4, endSec: 760, speaker: 'Priya', text: 'Hi' })).toBe('[12:34 | 754s] Priya: Hi');
    expect(transcriptLength([seg(0)])).toBeGreaterThan(10);
  });
});

describe('heuristics', () => {
  const syllabus = [
    { id: 'top_bfs', name: 'BFS and the visited set' },
    { id: 'top_dfs', name: 'DFS and its uses' },
    { id: 'top_dij', name: 'Dijkstra shortest path' },
  ];

  it('maps topic titles to syllabus topics by word overlap', () => {
    expect(matchSyllabusTopic('Visited set bugs in BFS', syllabus)).toBe('top_bfs');
    expect(matchSyllabusTopic('Dijkstra with a heap', syllabus)).toBe('top_dij');
    expect(matchSyllabusTopic('Course logistics', syllabus)).toBeNull();
  });

  it('drafts topics from the plan and a grounded summary', () => {
    const segments = [
      { startSec: 0, endSec: 9, speaker: 'Priya', text: 'BFS uses a queue. It goes level by level.' },
      { startSec: 50, endSec: 55, speaker: 'Aarav', text: 'Why a queue?' },
      { startSec: 200, endSec: 210, speaker: 'Priya', text: 'For practice tonight, implement BFS.' },
    ];
    const topics = draftTopics(segments, 300, ['BFS', 'Practice']).topics;
    expect(topics).toEqual([
      { title: 'BFS', startSec: 0, endSec: 150 },
      { title: 'Practice', startSec: 150, endSec: 300 },
    ]);
    const s = draftSummary(segments, topics, 'Priya');
    expect(s.tldr).toContain('BFS and Practice');
    expect(s.topics[0]?.summary).toContain('BFS uses a queue.');
    expect(s.keyMoments[0]).toMatchObject({ atSec: 50 });
    expect(s.followUps[0]).toContain('practice tonight');
  });
});
