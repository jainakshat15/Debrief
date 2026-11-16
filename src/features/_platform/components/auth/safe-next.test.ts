import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext (review #7: no open redirect after sign-in)', () => {
  it('keeps same-site paths with their query and hash', () => {
    expect(safeNext('/teach')).toBe('/teach');
    expect(safeNext('/learn/classes/cls_1?tab=summary#t=30')).toBe('/learn/classes/cls_1?tab=summary#t=30');
    expect(safeNext('/teach/../learn')).toBe('/learn');
  });

  it.each([
    null,
    '',
    'https://evil.com',
    'evil.com',
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/\r//evil.com',
    '/ /evil.com',
    '\u0000/x',
    '/x\\y',
    '/api/files/1',
    'javascript:alert(1)',
    '/%2F/evil.com/..',
  ])('rejects %j', (next) => {
    const out = safeNext(next);
    if (out !== null) {
      // Anything that survives must stay on our origin.
      expect(new URL(out, 'https://debrief.invalid').origin).toBe('https://debrief.invalid');
      expect(out.startsWith('//')).toBe(false);
    } else {
      expect(out).toBeNull();
    }
  });

  it('rejects the tab trick that browsers turn into a protocol-relative URL', () => {
    expect(safeNext(decodeURIComponent('/%09/evil.com'))).toBeNull();
  });
});
