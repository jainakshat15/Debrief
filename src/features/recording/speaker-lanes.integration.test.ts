import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { speakerTurns } from '@/db/schema';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { resetFakeRecall } from '@/lib/recall';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { loadSpeakerLanes, mergeTurns } from './server/queries';
import { speakerTurnsFrom } from './server/lifecycle';
import { getTeacherRecordingData } from './server/queries';
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, recordedClass } from './testing';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  setEnvForTests({ RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET, RECALL_PROVIDER: 'fake' });
});
afterAll(async () => {
  setEnvForTests(null);
  await t.close();
});
beforeEach(async () => {
  resetFakeRecall();
  await platformOn();
  actAs(null);
});

describe('speaker timeline helpers', () => {
  it('turns Recall entries into turns (open entries run to the next one) and merges close turns', () => {
    const p = (id: number) => ({ id, name: `P${id}`, is_host: id === 1, platform: null, extra_data: null });
    const turns = speakerTurnsFrom(
      [
        { participant: p(2), start_timestamp: { relative: 30, absolute: null }, end_timestamp: null },
        { participant: p(1), start_timestamp: { relative: 0, absolute: null }, end_timestamp: { relative: 25, absolute: null } },
        { participant: p(1), start_timestamp: { relative: 40, absolute: null }, end_timestamp: { relative: 40, absolute: null } },
      ],
      100,
    );
    expect(turns).toEqual([
      { speakerExternalId: '1', startSec: 0, endSec: 25 },
      { speakerExternalId: '2', startSec: 30, endSec: 40 },
    ]);
    expect(mergeTurns([[10, 20], [0, 5], [21, 30], [40, 41]])).toEqual([[0, 5], [10, 30], [40, 41]]);
  });
});

describe('who talked when', () => {
  it('stores the speaker timeline on import and shows one lane per speaker, teacher first', async () => {
    const { cls, teacher, recordingId } = await recordedClass();
    const stored = await getDb().select().from(speakerTurns).where(eq(speakerTurns.recordingId, recordingId));
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((s) => s.classId === cls.id && s.orgId === teacher.orgId && s.endSec >= s.startSec)).toBe(true);

    actAs(teacher.user, { workspace: teacher.orgId });
    const data = await getTeacherRecordingData(await getTeacherContext(), cls.id);
    expect(data.lanes.length).toBeGreaterThan(1);
    expect(data.lanes[0]?.role).toBe('teacher');
    for (const lane of data.lanes) {
      expect(lane.turns.length).toBeGreaterThan(0);
      expect(lane.talkSec).toBeGreaterThan(0);
    }
  });

  it('falls back to transcript lines when there is no speaker timeline', async () => {
    const { recordingId } = await recordedClass();
    const fromTimeline = await loadSpeakerLanes(recordingId);
    await getDb().delete(speakerTurns).where(eq(speakerTurns.recordingId, recordingId));
    const fromTranscript = await loadSpeakerLanes(recordingId);
    expect(fromTranscript.map((l) => l.name).sort()).toEqual(fromTimeline.map((l) => l.name).sort());
  });

  it('is blocked when recording is off and hidden from other workspaces', async () => {
    const { cls, teacher } = await recordedClass();
    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(other.user, { workspace: other.orgId });
    await expect(getTeacherRecordingData(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await setTeacherFeatures(teacher.userId, ['scheduling']);
    actAs(teacher.user, { workspace: teacher.orgId });
    await expect(getTeacherRecordingData(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });
});
