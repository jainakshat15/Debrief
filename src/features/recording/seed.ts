import { participants, recordings, speakerTurns, transcriptSegments } from '@/db/schema';
import { enqueue } from '@/lib/jobs';
import type { FeatureSeed } from '@/lib/seed/types';
import { SEED_PRESENCE, SEED_TRANSCRIPTS } from './seed-data';

/**
 * Demo recordings: finished bot recordings with transcripts and participants for the ready / needs-review classes,
 * a recording still processing (Rahul's physics class), an uploaded recording (Elena), and scheduled bots for the
 * upcoming classes (queued for the app process, which talks to Recall or the fake provider).
 */
export const seed: FeatureSeed = async ({ db, world, log }) => {
  let created = 0;
  for (const c of world.classes) {
    const teacher = world.teachers.find((t) => t.userId === c.teacherId);
    const script = SEED_TRANSCRIPTS[c.key];
    if (c.status === 'scheduled') {
      await enqueue('recording.schedule-bot', { classId: c.classId }, { orgId: c.orgId, teacherId: c.teacherId, dedupeKey: `seed.schedule:${c.classId}`, db });
      continue;
    }
    if (c.status === 'processing') {
      await db.insert(recordings).values({
        orgId: c.orgId,
        classId: c.classId,
        source: 'bot',
        provider: 'recall',
        status: 'processing',
        transcriptStatus: 'processing',
        botName: 'BrightPath Notetaker',
        startedAt: c.startsAt,
        endedAt: new Date(c.startsAt.getTime() + 75 * 60_000),
        statusHistory: [
          { code: 'scheduled', subCode: null, at: new Date(c.startsAt.getTime() - 86_400_000).toISOString() },
          { code: 'joining_call', subCode: null, at: new Date(c.startsAt.getTime() - 120_000).toISOString() },
          { code: 'in_call_recording', subCode: null, at: c.startsAt.toISOString() },
          { code: 'call_ended', subCode: 'call_ended_by_host', at: new Date(c.startsAt.getTime() + 75 * 60_000).toISOString() },
        ],
      });
      created++;
      continue;
    }
    if (!script) continue;
    const upload = c.key === 'essay-1';
    const start = c.startsAt;
    const end = new Date(start.getTime() + script.durationSec * 1000);
    const [rec] = await db
      .insert(recordings)
      .values({
        orgId: c.orgId,
        classId: c.classId,
        source: upload ? 'upload' : c.key === 'graphs-1' ? 'link' : 'bot',
        provider: upload ? 'upload' : 'recall',
        status: 'done',
        transcriptStatus: 'done',
        botName: upload ? null : 'BrightPath Notetaker',
        sourceFilename: upload ? 'persuasive-writing-claims.mp4' : null,
        joinAt: upload ? null : new Date(start.getTime() - 120_000),
        startedAt: start,
        endedAt: end,
        durationSec: script.durationSec,
        language: 'en',
        importedAt: end,
        statusHistory: upload
          ? [{ code: 'uploaded', subCode: null, at: end.toISOString() }]
          : [
              { code: 'scheduled', subCode: null, at: new Date(start.getTime() - 86_400_000).toISOString() },
              { code: 'joining_call', subCode: null, at: new Date(start.getTime() - 110_000).toISOString() },
              { code: 'in_waiting_room', subCode: null, at: new Date(start.getTime() - 100_000).toISOString() },
              { code: 'in_call_recording', subCode: null, at: start.toISOString() },
              { code: 'call_ended', subCode: 'call_ended_by_host', at: end.toISOString() },
              { code: 'done', subCode: null, at: new Date(end.getTime() + 60_000).toISOString() },
            ],
      })
      .returning();
    if (!rec) continue;
    created++;

    // Participants: the teacher + students who joined (by name, as Recall reports them).
    const speakerKeys = new Set(script.lines.map((l) => l.s));
    const presence = SEED_PRESENCE[c.key] ?? [];
    const people = [
      { key: 'host', name: teacher?.name ?? 'Teacher', joined: 0, left: null as number | null },
      ...presence.map(([key, joined, left]) => ({
        key,
        name: world.students.find((s) => s.key === key)?.name ?? key,
        joined,
        left,
      })),
      ...[...speakerKeys]
        .filter((k) => k !== 'host' && !presence.some((p) => p[0] === k))
        .map((key) => ({ key, name: world.students.find((s) => s.key === key)?.name ?? key, joined: 0, left: null as number | null })),
    ];
    const talk = new Map<string, number>();
    script.lines.forEach((l, i) => {
      const next = script.lines[i + 1];
      const dur = Math.min(upload ? 600 : 240, (next?.t ?? script.durationSec) - l.t);
      talk.set(l.s, (talk.get(l.s) ?? 0) + Math.max(5, dur));
    });
    const inserted = await db
      .insert(participants)
      .values(
        people.map((p, i) => ({
          orgId: c.orgId,
          recordingId: rec.id,
          classId: c.classId,
          externalId: upload ? `speaker_${i}` : String(100 + i),
          name: p.key === 'host' ? (teacher?.name ?? 'Teacher') : p.key === 'zoya' ? 'zoya_k (iPhone)' : p.name,
          isHost: p.key === 'host',
          role: p.key === 'host' ? ('host' as const) : ('guest' as const),
          platform: upload ? null : 'desktop',
          firstJoinedAt: upload ? null : new Date(start.getTime() + p.joined * 1000),
          lastLeftAt: upload ? null : new Date(start.getTime() + (p.left ?? script.durationSec) * 1000),
          presenceSec: (p.left ?? script.durationSec) - p.joined,
          talkSec: Math.round(talk.get(p.key) ?? 0),
        })),
      )
      .returning({ id: participants.id, name: participants.name });
    const idOf = (key: string) => {
      const idx = people.findIndex((p) => p.key === key);
      return inserted[idx]?.id ?? null;
    };
    await db.insert(transcriptSegments).values(
      script.lines.map((l, seq) => {
        const next = script.lines[seq + 1];
        const person = people.find((p) => p.key === l.s);
        return {
          orgId: c.orgId,
          recordingId: rec.id,
          classId: c.classId,
          seq,
          participantId: idOf(l.s),
          speakerName: person?.key === 'host' ? (teacher?.name ?? 'Teacher') : (person?.name ?? l.s),
          startSec: l.t,
          endSec: Math.min(next ? next.t - 1 : l.t + 30, l.t + Math.max(8, l.text.split(' ').length * 0.45)),
          text: l.text,
        };
      }),
    );
    // Speaker timeline ("Who talked when"): bot recordings get turns as Recall reports them — the teacher talks
    // until the next person starts (with short pauses every couple of minutes), students for their line plus a
    // quick follow-up now and then. Uploads have no timeline (lanes come from the transcript).
    if (!upload) {
      const turns: { participantId: string | null; startSec: number; endSec: number }[] = [];
      script.lines.forEach((l, i) => {
        const nextT = script.lines[i + 1]?.t ?? script.durationSec;
        const pid = idOf(l.s);
        if (l.s === 'host') {
          for (let s = l.t; s < nextT - 2; s += 150) turns.push({ participantId: pid, startSec: s, endSec: Math.min(nextT - 2, s + 138) });
        } else {
          const end = Math.min(nextT - 1, l.t + Math.max(6, l.text.split(' ').length * 0.45));
          turns.push({ participantId: pid, startSec: l.t, endSec: end });
          if (i % 2 === 0 && nextT - l.t > 40) turns.push({ participantId: pid, startSec: l.t + 30, endSec: l.t + 36 });
        }
      });
      await db.insert(speakerTurns).values(
        turns.map((t) => ({ orgId: c.orgId, recordingId: rec.id, classId: c.classId, ...t })),
      );
    }
  }
  // Keep the bot reconcile loop running in the app (it picks up new classes the scheduler missed).
  const slot = Math.floor(Date.now() / (15 * 60_000));
  await enqueue('recording.reconcile', { slot }, { runAt: new Date(slot * 15 * 60_000), dedupeKey: `recording.reconcile:${slot}`, db });
  log(`${created} recordings (bot, link, upload, processing); scheduled bots queued for upcoming classes`);
};
