import { describe, expect, it } from 'vitest';

/** The class recorder's own logic (plain JavaScript in `extension/`). The whole extension runs in tests/recorder. */
interface Scene {
  people: string[];
  active: string[];
  self?: string;
  muted?: boolean | null;
  complete?: boolean;
}
interface Tracker {
  live: string[];
  see(t: number, scene: Scene): void;
  tick(t: number, mic: number, call: number): void;
  result(ms: number): {
    participants: { name: string; isSelf: boolean; joinedMs: number; leftMs: number }[];
    turns: { speaker: number; startMs: number; endMs: number }[];
  };
}
interface ClassRow {
  id: string;
  startsAt: string;
  durationMin: number;
  meetingUrl: string | null;
}
const load = (file: string): Promise<unknown> => import(/* @vite-ignore */ `../../extension/${file}.js`);
const { SpeakerTracker, UNKNOWN } = (await load('tracker')) as { SpeakerTracker: new (teacher: string) => Tracker; UNKNOWN: string };
const { matchClass, meetingKey, platformOf, clock } = (await load('shared')) as {
  matchClass(classes: ClassRow[], url: string, now: number): ClassRow | null;
  meetingKey(url: string): string | null;
  platformOf(url: string): string | null;
  clock(ms: number): string;
};

const LOUD = 0.1;
/** Plays scenes through the tracker: each lasts `ms`, with these sound levels. */
function play(teacher: string, steps: { ms: number; scene: Scene; mic?: number; call?: number }[]) {
  const tracker = new SpeakerTracker(teacher);
  let t = 0;
  for (const s of steps) {
    for (const end = t + s.ms; t < end; t += 200) {
      tracker.see(t, { self: '', muted: null, complete: false, ...s.scene });
      tracker.tick(t, s.mic ?? 0, s.call ?? 0);
    }
  }
  const r = tracker.result(t);
  return { ...r, said: r.turns.map((x) => [r.participants[x.speaker]?.name, x.startMs, x.endMs]) };
}
const people = ['Priya Sharma', 'Aarav Patel', 'Sneha Iyer'];

describe('who spoke when', () => {
  it('uses the microphone for the teacher and the page for everyone else', () => {
    const { said, participants } = play('Priya Sharma', [
      { ms: 3000, scene: { people, active: [] }, mic: LOUD },
      { ms: 2000, scene: { people, active: [] } },
      { ms: 3000, scene: { people, active: ['Aarav Patel'] }, call: LOUD },
      { ms: 2000, scene: { people, active: [] } },
    ]);
    expect(said).toEqual([
      ['Priya Sharma', 0, 2800],
      ['Aarav Patel', 4800, 7800],
    ]);
    expect(participants.filter((p) => p.isSelf).map((p) => p.name)).toEqual(['Priya Sharma']);
    expect(participants).toHaveLength(3);
  });

  it('keeps a short pause in one turn, and drops blips', () => {
    const aarav = { people, active: ['Aarav Patel'] };
    const { said } = play('Priya Sharma', [
      { ms: 2000, scene: aarav, call: LOUD },
      { ms: 800, scene: { people, active: [] } },
      { ms: 2000, scene: aarav, call: LOUD },
      { ms: 3000, scene: { people, active: [] } },
      { ms: 200, scene: { people, active: [] }, mic: LOUD },
      { ms: 2000, scene: { people, active: [] } },
    ]);
    expect(said).toHaveLength(1);
  });

  it('records nothing from a muted microphone, or from a silent call', () => {
    const { said } = play('Priya Sharma', [{ ms: 4000, scene: { people, active: ['Aarav Patel'], muted: true }, mic: LOUD }]);
    expect(said).toEqual([]);
  });

  it('knows the only other person, and says so when it can’t tell who speaks', () => {
    const scene = { people: ['Priya Sharma', 'Aarav Patel'], active: [] };
    expect(play('Priya Sharma', [{ ms: 3000, scene, call: LOUD }]).said[0]?.[0]).toBe('Aarav Patel');
    expect(play('Priya Sharma', [{ ms: 5000, scene: { people, active: [] }, call: LOUD }]).said.map((s) => s[0])).toEqual([UNKNOWN]);
  });

  it('finds the teacher under a slightly different meeting name, without confusing similar ones', () => {
    const { participants } = play('Priya Sharma', [{ ms: 1000, scene: { people: ['Priya', 'Priyanka Rao'], active: [] } }]);
    expect(participants.map((p) => [p.name, p.isSelf])).toEqual([
      ['Priya Sharma', true],
      ['Priyanka Rao', false],
    ]);
  });

  it('marks someone as gone only when the full people list says so', () => {
    const steps = (complete: boolean) => [
      { ms: 2000, scene: { people, active: [], complete } },
      { ms: 2000, scene: { people: people.slice(0, 2), active: [], complete } },
    ];
    const left = (complete: boolean) => play('Priya Sharma', steps(complete)).participants.find((p) => p.name === 'Sneha Iyer')?.leftMs;
    expect(left(false)).toBe(4000);
    expect(left(true)).toBe(2000);
  });
});

describe('meetings', () => {
  it('knows the supported sites', () => {
    expect(platformOf('https://meet.google.com/abc-defg-hij')).toBe('Google Meet');
    expect(platformOf('https://app.zoom.us/wc/123456789/join')).toBe('Zoom');
    expect(platformOf('https://teams.live.com/v2/')).toBe('Microsoft Teams');
    expect(platformOf('https://school.webex.com/meet/x')).toBe('Webex');
    expect(platformOf('https://evil-zoom.us/')).toBeNull();
    expect(platformOf('https://meet.google.com.evil.example/')).toBeNull();
  });

  it('matches the open meeting to a scheduled class', () => {
    const now = Date.parse('2026-12-28T10:00:00Z');
    const cls = (id: string, startsAt: string, meetingUrl: string | null) => ({ id, startsAt, durationMin: 60, meetingUrl });
    const classes = [
      cls('soon', '2026-12-28T10:10:00Z', null),
      cls('zoom', '2026-12-28T15:00:00Z', 'https://us02web.zoom.us/j/81234567890?pwd=x'),
      cls('late', '2026-12-28T20:00:00Z', null),
    ];
    expect(matchClass(classes, 'https://app.zoom.us/wc/81234567890/join', now)?.id).toBe('zoom');
    expect(matchClass(classes, 'https://meet.google.com/abc-defg-hij', now)?.id).toBe('soon');
    expect(matchClass(classes.slice(1), 'https://meet.google.com/abc-defg-hij', now)).toBeNull();
    expect(meetingKey('https://example.com/')).toBeNull();
    expect(clock(3_723_000)).toBe('1:02:03');
  });
});
