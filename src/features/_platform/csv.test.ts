import { describe, expect, it } from 'vitest';
import { nameFromEmail, parseRosterCsv, splitCsvLine } from './csv';
import { matchRouteFeature } from './route-match';
import { featureForPath } from './route-features';

describe('roster CSV', () => {
  it('reads headers in any order, quotes, bare emails and reports bad rows', () => {
    const r = parseRosterCsv(
      '﻿Email,Full name\r\nsneha@x.com,"Iyer, Sneha"\nBAD\n\nAARAV@x.com,Aarav\naarav@x.com,Dupe\n',
    );
    expect(r.rows).toEqual([
      { line: 2, name: 'Iyer, Sneha', email: 'sneha@x.com' },
      { line: 5, name: 'Aarav', email: 'aarav@x.com' },
    ]);
    expect(r.errors.map((e) => e.line)).toEqual([3]);
    expect(r.duplicates.map((e) => e.line)).toEqual([6]);
  });

  it('works without a header and with one email per line', () => {
    expect(parseRosterCsv('Rohan Gupta,rohan@x.com').rows).toEqual([
      { line: 1, name: 'Rohan Gupta', email: 'rohan@x.com' },
    ]);
    expect(parseRosterCsv('diya.menon@x.com').rows[0]).toMatchObject({ name: 'Diya Menon' });
    expect(splitCsvLine('a;"b ""c""";d')).toEqual(['a', 'b "c"', 'd']);
    expect(nameFromEmail('kabir_singh@x.com')).toBe('Kabir Singh');
  });
});

describe('route → feature', () => {
  it('maps feature pages from manifests and the ownership table, leaves core pages alone', () => {
    expect(featureForPath('/teach/classes/cls_1')).toBe('scheduling');
    expect(featureForPath('/teach/quizzes')).toBe('quizzes');
    expect(featureForPath('/teach/grading')).toBe('assignments');
    expect(featureForPath('/learn/marks')).toBe('assignments');
    expect(featureForPath('/learn')).toBe('student_portal');
    expect(featureForPath('/teach')).toBeNull();
    expect(featureForPath('/teach/settings')).toBeNull();
    expect(featureForPath('/teach/batches/bat_1')).toBeNull();
    expect(featureForPath('/learn/join')).toBeNull();
    expect(matchRouteFeature({ prefixes: [['/a', 'quizzes']], exact: [] }, '/ab')).toBeNull();
  });
});
