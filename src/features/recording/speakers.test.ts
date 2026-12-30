import { describe, expect, it } from 'vitest';
import { linesBySpeaker, type TimedWords } from './speakers';

const say = (start: number, text: string, step = 0.5): TimedWords => {
  const words = text.split(' ').map((w, i): [number, string] => [start + i * step, w]);
  return { startSec: start, endSec: start + words.length * step, words };
};
const turn = (participantId: string, startSec: number, endSec: number) => ({
  participantId,
  startSec,
  endSec,
});

describe('linesBySpeaker', () => {
  it('splits a sentence where the speaker changes', () => {
    const lines = linesBySpeaker(
      [say(0, 'what is x x is five yes')],
      [turn('sneha', 1.5, 9), turn('teacher', 0, 1.5)],
    );
    expect(lines.map((l) => [l.participantId, l.text])).toEqual([
      ['teacher', 'what is x'],
      ['sneha', 'x is five yes'],
    ]);
    expect(lines[0]?.endSec).toBe(1.5);
  });

  it('ignores a short wobble of the speaker mark', () => {
    const lines = linesBySpeaker([say(0, 'a b c d e f g h')], [turn('t', 0, 10), turn('s', 1.9, 2.2)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ participantId: 't', text: 'a b c d e f g h' });
  });

  it('takes the nearest speaker, then the last one, when nobody is marked', () => {
    const lines = linesBySpeaker([say(5, 'late mark'), say(60, 'no mark')], [turn('t', 6, 7)]);
    expect(lines.map((l) => l.participantId)).toEqual(['t', 't']);
  });

  it('finds a long turn that started far back and works without any turns', () => {
    const long = [turn('t', 0, 3600), ...Array.from({ length: 20 }, (_, i) => turn('s', 100 + i, 100.2 + i))];
    expect(linesBySpeaker([say(3000, 'still me')], long)[0]?.participantId).toBe('t');
    expect(linesBySpeaker([say(1, 'hello')], [])).toEqual([
      { participantId: null, startSec: 1, endSec: 1.5, text: 'hello' },
    ]);
    expect(linesBySpeaker([{ startSec: 1, endSec: 2, words: [] }], [])).toEqual([]);
  });
});
