/**
 * Works out who spoke when, from what the meeting page shows and how loud the microphone and the call are.
 * Pure: the recorder page feeds it a tick every 200 ms with the time since the recording started.
 */
const HOLD_MS = 1200; // a pause shorter than this stays one turn
const MIN_TURN_MS = 400;
const LEAD_MS = 200;
const MIC_LEVEL = 0.015;
const CALL_LEVEL = 0.006;
export const UNKNOWN = 'Unknown speaker';
const TEACHER = Symbol('teacher');

const norm = (s) => (s ?? '').trim().toLowerCase();
const words = (s) => norm(s).split(/\s+/).filter(Boolean);
/** "Priya" and "Priya Sharma" are the same person; "Priya" and "Priyanka" are not. */
function alike(a, b) {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  return x.length > 0 && x.every((w) => y.includes(w));
}

export class SpeakerTracker {
  /** @param {string} teacher the signed-in teacher's name */
  constructor(teacher) {
    this.teacher = teacher || 'Teacher';
    this.self = null; // the teacher's name as the meeting shows it
    this.scene = { people: [], active: [], self: '', muted: null, complete: false };
    this.sceneAt = -Infinity;
    this.people = new Map(); // name → { joined, left }
    this.open = new Map(); // speaker → { start, last }
    this.done = [];
    this.loudAt = -Infinity;
    this.unknownFrom = null;
    this.live = [];
    this.votes = new Map();
  }

  /** What the meeting page shows now. */
  see(t, scene) {
    this.scene = scene;
    this.sceneAt = t;
    if (!this.self) this.self = this.findSelf();
    for (const name of new Set([...scene.people, ...scene.active])) {
      const p = this.people.get(name);
      if (p) p.left = null;
      else this.people.set(name, { joined: t, left: null });
    }
    // Only the full people list proves that someone left; a missing video tile doesn't.
    if (scene.complete) {
      for (const [name, p] of this.people) if (p.left === null && !scene.people.includes(name)) p.left = t;
    }
  }

  findSelf() {
    const { people, self } = this.scene;
    for (const wanted of [self, this.teacher]) {
      if (!wanted) continue;
      const exact = people.filter((p) => norm(p) === norm(wanted));
      if (exact.length === 1) return exact[0];
      const close = people.filter((p) => alike(p, wanted));
      if (close.length === 1) return close[0];
    }
    return null;
  }

  /** The microphone is loud, the call is quiet and exactly one tile lights up: that tile is the teacher. */
  voteSelf(t, micLevel) {
    if (this.self || this.scene.muted !== false || micLevel <= MIC_LEVEL || t - this.loudAt < 900 || t - this.sceneAt > 1000)
      return;
    const active = this.scene.active.filter((n) => norm(n) !== 'you'); // captions call the teacher "You"
    if (active.length !== 1) return;
    this.votes.set(active[0], (this.votes.get(active[0]) ?? 0) + 1);
    const [first, second] = [...this.votes].sort((a, b) => b[1] - a[1]);
    if (first[1] >= 8 && first[1] > 2 * (second?.[1] ?? 0)) this.self = first[0];
  }

  /** The name to show for someone the meeting calls `name`. */
  label(name) {
    return this.isSelf(name) ? this.teacher : name;
  }

  isSelf(name) {
    return norm(name) === 'you' || (this.self !== null && norm(name) === norm(this.self));
  }

  tick(t, micLevel, callLevel) {
    const speaking = new Set();
    if (this.scene.muted !== true && micLevel > MIC_LEVEL) speaking.add(TEACHER);
    if (callLevel > CALL_LEVEL) this.loudAt = t;
    this.voteSelf(t, micLevel);
    if (t - this.loudAt < 400) {
      const fresh = t - this.sceneAt < 1500;
      let who = fresh ? this.scene.active.filter((n) => !this.isSelf(n)) : [];
      const others = this.scene.people.filter((n) => !this.isSelf(n));
      // One other person in the call: it can only be them.
      if (!who.length && others.length === 1) who = others;
      if (who.length) {
        who.forEach((n) => speaking.add(n));
        this.unknownFrom = null;
      } else if (this.unknownFrom === null) this.unknownFrom = t;
      else if (t - this.unknownFrom > 1500) speaking.add(UNKNOWN);
    } else this.unknownFrom = null;

    for (const n of speaking) {
      const o = this.open.get(n);
      if (o) o.last = t;
      else this.open.set(n, { start: Math.max(0, t - LEAD_MS), last: t });
    }
    for (const [n, o] of this.open) {
      if (t - o.last <= HOLD_MS) continue;
      this.open.delete(n);
      this.done.push({ who: n, start: o.start, end: o.last });
    }
    this.live = [...speaking].map((n) => (n === TEACHER ? this.teacher : n));
  }

  /** People and turns in the shape the website stores. */
  result(durationMs) {
    const names = [TEACHER];
    const index = (who) => {
      const key = who !== TEACHER && this.isSelf(who) ? TEACHER : who;
      const i = names.indexOf(key);
      return i >= 0 ? i : names.push(key) - 1;
    };
    for (const n of this.people.keys()) index(n);
    const turns = [...this.done, ...[...this.open].map(([who, o]) => ({ who, start: o.start, end: o.last }))]
      .filter((s) => s.end - s.start >= MIN_TURN_MS)
      .sort((a, b) => a.start - b.start)
      .map((s) => ({ speaker: index(s.who), startMs: Math.round(s.start), endMs: Math.round(Math.min(s.end, durationMs)) }));
    const participants = names.map((n) => {
      const p = this.people.get(n === TEACHER ? this.self : n);
      return {
        name: n === TEACHER ? this.teacher : n,
        isSelf: n === TEACHER,
        joinedMs: Math.round(Math.min(durationMs, p?.joined ?? 0)),
        leftMs: Math.round(Math.min(durationMs, p?.left ?? durationMs)),
      };
    });
    return { durationMs: Math.round(durationMs), participants, turns };
  }
}
