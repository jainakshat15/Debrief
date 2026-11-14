import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIBRARY_QUERY,
  averageBestPercent,
  compareLibraryRows,
  libraryQueryString,
  parseLibraryQuery,
  type LibrarySort,
  type SortableLibraryRow,
} from './library-query';

describe('library query in the URL', () => {
  it('parses known params and falls back to defaults for missing or invalid ones', () => {
    expect(parseLibraryQuery({})).toEqual(DEFAULT_LIBRARY_QUERY);
    const q = parseLibraryQuery({
      in: 'ch:chp_123',
      q: 'graphs',
      type: 'quiz',
      class: 'none',
      level: 'hard',
      sort: 'score',
      view: 'list',
      batch: ['bat_1', 'bat_2'],
    });
    expect(q).toMatchObject({
      node: 'ch:chp_123',
      q: 'graphs',
      type: 'quiz',
      cls: 'none',
      diff: 'hard',
      sort: 'score',
      view: 'list',
      batch: 'bat_1',
    });
    const bad = parseLibraryQuery({ sort: 'loudest', view: 'table', in: 'xx:1', type: '<script>' });
    expect(bad).toEqual(DEFAULT_LIBRARY_QUERY);
  });

  it('reads URLSearchParams too', () => {
    expect(parseLibraryQuery(new URLSearchParams('sort=title&status=draft'))).toMatchObject({
      sort: 'title',
      status: 'draft',
    });
  });

  it('writes only non-default values and round-trips', () => {
    expect(libraryQueryString(DEFAULT_LIBRARY_QUERY)).toBe('');
    const q = { ...DEFAULT_LIBRARY_QUERY, node: 'tp:top_9', q: ' bfs ', sort: 'score' as const, view: 'list' as const };
    const s = libraryQueryString(q);
    expect(s).toBe('?in=tp%3Atop_9&q=bfs&sort=score&view=list');
    expect(parseLibraryQuery(new URLSearchParams(s.slice(1)))).toEqual({ ...q, q: 'bfs' });
  });
});

describe('library sorting', () => {
  const row = (title: string, createdAt: string, averagePercent: number | null, audience = 0): SortableLibraryRow => ({
    title,
    createdAt,
    averagePercent,
    audience,
  });
  const rows = [
    row('Notes', '2026-01-03', null, 5),
    row('Quiz low', '2026-01-01', 40, 2),
    row('Quiz high', '2026-01-02', 90, 1),
    row('Quiz untaken', '2026-01-04', null),
  ];
  const titles = (sort: LibrarySort) => [...rows].sort(compareLibraryRows(sort)).map((r) => r.title);

  it('Highest average score puts scored quizzes first and everything else last, newest first', () => {
    expect(titles('score')).toEqual(['Quiz high', 'Quiz low', 'Quiz untaken', 'Notes']);
  });

  it('keeps the other sorts', () => {
    expect(titles('new')).toEqual(['Quiz untaken', 'Notes', 'Quiz high', 'Quiz low']);
    expect(titles('old')).toEqual(['Quiz low', 'Quiz high', 'Notes', 'Quiz untaken']);
    expect(titles('title')).toEqual(['Notes', 'Quiz high', 'Quiz low', 'Quiz untaken']);
    expect(titles('used')[0]).toBe('Notes');
  });
});

describe('averageBestPercent', () => {
  it('averages each student’s best finished score', () => {
    expect(
      averageBestPercent([
        { studentId: 'a', score: 5, maxScore: 10, finished: true },
        { studentId: 'a', score: 9, maxScore: 10, finished: true },
        { studentId: 'b', score: 6, maxScore: 10, finished: true },
        { studentId: 'c', score: 10, maxScore: 10, finished: false },
        { studentId: 'd', score: null, maxScore: 10, finished: true },
      ]),
    ).toBe(75);
    expect(averageBestPercent([])).toBeNull();
  });
});
