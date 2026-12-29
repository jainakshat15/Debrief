import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { attendance, classes, driveConnections, participants, recordings, speakerTurns } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { getTeacherContext, getStudentContext } from '@/lib/context';
import { setTeacherFeatures } from '@/lib/tenancy';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { startFakeGoogle } from '../../../tests/support/fake-google.mjs';
/* eslint-disable no-restricted-imports -- the test drives the real routes end to end */
import { GET as callback } from '@/app/api/drive/callback/route';
import { GET as connect } from '@/app/api/drive/connect/route';
import { GET as download } from '@/app/api/extension/download/route';
import { POST as finish } from '@/app/api/extension/recordings/route';
import { GET as session } from '@/app/api/extension/session/route';
import { POST as startUpload } from '@/app/api/extension/uploads/route';
import { GET as media } from '@/app/api/recordings/[id]/media/route';
/* eslint-enable no-restricted-imports */
import { chooseDriveFolderAction, disconnectDriveAction, newDriveFolderAction, shareRecordingAction } from './actions';
import { getStudentRecordingData, getTeacherRecordingData } from './server/queries';
import { drainAll, makeClassWorld } from './testing';

let t: TestDb;
let google: Awaited<ReturnType<typeof startFakeGoogle>>;
const FREE = ['scheduling', 'recording', 'attendance', 'student_portal'] as const;

beforeAll(async () => {
  t = await createTestDb();
  google = await startFakeGoogle();
  await platformOn();
});
afterAll(async () => {
  await t.close();
  await google.close();
});
function env(extra: Record<string, string> = {}) {
  setEnvForTests({
    GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_OAUTH_BASE_URL: google.url,
    GOOGLE_API_BASE_URL: google.url,
    ...extra,
  });
}
afterEach(() => {
  setEnvForTests(null);
  google.state.refuseRefresh = false;
  google.state.scope = null;
});

const none = { params: Promise.resolve({}) };
const post = (body: unknown) => new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) });
const data = async <T = Record<string, unknown>>(res: Response) => ((await res.json()) as { data: T }).data;

/** Goes to Google and back like the browser does; returns where the teacher lands. */
async function throughGoogle(mode: 'connect' | 'pick') {
  const out = await connect(new Request(`http://x/api/drive/connect?mode=${mode}`), none);
  const back = await fetch(out.headers.get('location') as string, { redirect: 'manual' });
  const res = await callback(new Request(back.headers.get('location') as string), none);
  return new URL(res.headers.get('location') as string).searchParams.get('drive');
}

const speakers = {
  durationMs: 60_000,
  participants: [
    { name: 'Priya Sharma', isSelf: true, joinedMs: 0, leftMs: 60_000 },
    { name: 'Aarav Patel', joinedMs: 1000, leftMs: 60_000 },
  ],
  turns: [
    { speaker: 0, startMs: 250, endMs: 20_125 },
    { speaker: 1, startMs: 21_375, endMs: 25_000 },
  ],
};

async function record(classId: string | null, clientId: string = crypto.randomUUID(), video = Buffer.alloc(5000, 7)) {
  const about = { clientId, classId, title: 'Algebra', startedAt: new Date(Date.now() - 60_000).toISOString() };
  const { uploadUrl } = await data<{ uploadUrl: string }>(
    await startUpload(post({ ...about, mimeType: 'video/webm', sizeBytes: video.length }), none),
  );
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-range': `bytes 0-${video.length - 1}/${video.length}` },
    body: new Uint8Array(video),
  });
  const { id: driveFileId } = (await put.json()) as { id: string };
  const body = { ...about, driveFileId, meetingUrl: 'https://meet.google.com/abc-defg-hij', ...speakers };
  return { body, res: await finish(post(body), none) };
}

describe('class recorder', () => {
  it('connects Drive, records, plays, and shares with students', async () => {
    env({ RECALL_PROVIDER: '' });
    const world = await makeClassWorld({ features: [...FREE], startsInMin: -1 });
    actAs(world.teacher.user);
    expect(await data(await session(new Request('http://x'), none))).toMatchObject({
      user: { name: 'Priya Sharma' },
      recording: true,
      drive: { configured: true, connected: false },
      classes: [{ id: world.cls.id }],
    });
    // No Drive yet: a clear refusal, nothing stored.
    const early = await startUpload(
      post({ clientId: crypto.randomUUID(), startedAt: new Date().toISOString(), mimeType: 'video/webm', sizeBytes: 5 }),
      none,
    );
    expect(early.status).toBe(409);

    expect(await throughGoogle('connect')).toBe('connected');
    const [row] = await getDb().select().from(driveConnections).where(eq(driveConnections.userId, world.teacher.userId));
    expect(row).toMatchObject({ googleEmail: 'priya@gmail.example', folderName: 'Debrief Classes', status: 'active' });
    expect(row?.refreshTokenEnc).not.toContain('refresh');

    const { body, res } = await record(world.cls.id);
    const saved = await data<{ classId: string; recordingId: string }>(res);
    expect(saved.classId).toBe(world.cls.id);
    // The recorder may send it again after a lost answer.
    expect(await data(await finish(post(body), none))).toEqual(saved);
    expect(await getDb().select().from(recordings).where(eq(recordings.classId, world.cls.id))).toHaveLength(1);
    expect([...google.state.files.values()].some((f) => f.name.endsWith('who spoke.txt') && String(f.data).includes('00:00:21.375'))).toBe(true);

    const view = await getTeacherRecordingData(await getTeacherContext(), world.cls.id);
    expect(view.cls.status).toBe('needs_review');
    expect(view.recording).toMatchObject({ source: 'extension', status: 'done', transcriptStatus: 'pending', durationSec: 60 });
    expect(view.playback.src).toBe(`/api/recordings/${saved.recordingId}/media`);
    expect(view.lanes.map((l) => [l.name, l.role])).toEqual([
      ['Priya Sharma', 'teacher'],
      ['Aarav Patel', 'guest'],
    ]);
    const turns = await getDb().select().from(speakerTurns).where(eq(speakerTurns.recordingId, saved.recordingId));
    expect(turns.map((x) => x.startSec).sort()).toEqual([0.25, 21.375]);

    await drainAll();
    const marks = await getDb().select().from(attendance).where(eq(attendance.classId, world.cls.id));
    expect(marks.find((m) => m.studentId === world.aarav.studentId)?.status).toBe('present');

    const play = (range?: string) =>
      media(new Request('http://x', range ? { headers: { range } } : {}), { params: Promise.resolve({ id: saved.recordingId }) });
    const part = await play('bytes=10-19');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 10-19/5000');
    expect((await part.arrayBuffer()).byteLength).toBe(10);
    expect((await play('bytes=9000-')).status).toBe(416);

    // A student sees nothing until it is shared, and nothing after it is taken back.
    actAs(world.aarav.user);
    expect((await play('bytes=0-1')).status).toBe(404);
    actAs(world.teacher.user);
    expect(await shareRecordingAction({ classId: world.cls.id, shared: true })).toMatchObject({ ok: true });
    actAs(world.aarav.user);
    expect((await play('bytes=0-1')).status).toBe(206);
    const student = await getStudentRecordingData(await getStudentContext(), world.cls.id);
    expect(student.shared).toBe(true);
    expect(student.playback.driveUrl).toBeUndefined();
    actAs(world.teacher.user);
    await shareRecordingAction({ classId: world.cls.id, shared: false });
    actAs(world.aarav.user);
    expect((await play('bytes=0-1')).status).toBe(404);

    // Recording turned off: nobody can play it, not even the teacher or a student it was shared with.
    actAs(world.teacher.user);
    await shareRecordingAction({ classId: world.cls.id, shared: true });
    await setTeacherFeatures(world.teacher.userId, ['scheduling', 'student_portal']);
    expect((await play('bytes=0-1')).status).toBe(404);
    actAs(world.aarav.user);
    expect((await play('bytes=0-1')).status).toBe(404);
  });

  it('makes a class for a recording without one', async () => {
    env();
    const teacher = await makeTeacher({ features: [...FREE] });
    actAs(teacher.user);
    await throughGoogle('connect');
    const { classId } = await data<{ classId: string }>((await record(null)).res);
    const [cls] = await getDb().select().from(classes).where(eq(classes.id, classId));
    expect(cls).toMatchObject({ title: 'Algebra', recordingSource: 'extension', status: 'needs_review', meetingPlatform: 'google_meet' });
  });

  it('keeps teachers out of each other’s classes, files and recordings', async () => {
    env();
    const world = await makeClassWorld({ features: [...FREE], startsInMin: -1 });
    actAs(world.teacher.user);
    await throughGoogle('connect');
    const mine = await record(world.cls.id);
    const { recordingId } = await data<{ recordingId: string }>(mine.res);

    const other = await makeTeacher({ features: [...FREE] });
    actAs(other.user);
    await throughGoogle('connect');
    const base = { startedAt: new Date().toISOString(), mimeType: 'video/webm', sizeBytes: 5 };
    expect((await startUpload(post({ ...base, clientId: crypto.randomUUID(), classId: world.cls.id }), none)).status).toBe(404);
    // Someone else's Drive file, or any file we didn't hand out a link for.
    expect((await finish(post({ ...mine.body, classId: null, clientId: crypto.randomUUID() }), none)).status).toBe(404);
    expect(
      (await media(new Request('http://x'), { params: Promise.resolve({ id: recordingId }) })).status,
    ).toBe(404);
    // A link Google sends back can't connect a Drive to another account.
    const out = await connect(new Request('http://x/api/drive/connect'), none);
    const back = await fetch(out.headers.get('location') as string, { redirect: 'manual' });
    actAs(world.teacher.user);
    const res = await callback(new Request(back.headers.get('location') as string), none);
    expect(res.headers.get('location')).toMatch(/drive=expired$/);
  });

  it('changes folders, and notices when Google ends the connection', async () => {
    env();
    const teacher = await makeTeacher({ features: [...FREE] });
    actAs(teacher.user);
    google.state.scope = 'openid email';
    expect(await throughGoogle('connect')).toBe('no_access');
    google.state.scope = null;
    await throughGoogle('connect');
    expect(await newDriveFolderAction({ name: 'JEE 2027' })).toMatchObject({ ok: true, data: { name: 'JEE 2027' } });
    expect(await throughGoogle('pick')).toBe('folder');
    const now = async () => (await getDb().select().from(driveConnections).where(eq(driveConnections.userId, teacher.userId)))[0];
    expect((await now())?.folderName).toBe('Picked folder');
    const folder = google.state.addFolder('Other');
    expect(await chooseDriveFolderAction({ folderId: folder.id })).toMatchObject({ ok: true });
    await getDb().update(driveConnections).set({ accessTokenExpiresAt: null }).where(eq(driveConnections.userId, teacher.userId));
    google.state.refuseRefresh = true;
    expect(await newDriveFolderAction({ name: 'x' })).toMatchObject({ ok: false, error: { message: expect.stringMatching(/connected again/) } });
    expect((await now())?.status).toBe('revoked');
    expect(await disconnectDriveAction(undefined)).toMatchObject({ ok: true });
    expect(await now()).toBeUndefined();
  });

  it('is off when class recording is off', async () => {
    env();
    const teacher = await makeTeacher({ features: ['scheduling'] });
    actAs(teacher.user);
    expect(await data(await session(new Request('http://x'), none))).toMatchObject({ recording: false, classes: [] });
    for (const res of [
      await startUpload(post({}), none),
      await finish(post({}), none),
      await download(new Request('http://x'), none),
      await connect(new Request('http://x/api/drive/connect'), none),
    ])
      expect(res.status).toBe(403);
    expect(await shareRecordingAction({ classId: 'cls_x', shared: true })).toMatchObject({ ok: false });
    expect(await getDb().select().from(participants).where(eq(participants.orgId, teacher.orgId))).toEqual([]);
    actAs(null);
    expect((await session(new Request('http://x'), none)).status).toBe(401);
  });

  it('hands out the extension with this website’s address in it', async () => {
    env({ APP_URL: 'https://debrief.example' });
    const teacher = await makeTeacher({ features: [...FREE] });
    actAs(teacher.user);
    const res = await download(new Request('http://x'), none);
    const zip = Buffer.from(await res.arrayBuffer()).toString('latin1');
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(zip).toContain('debrief-recorder/manifest.json');
    expect(zip).toContain('https://debrief.example/*');
    expect(zip).toContain('APP_URL = "https://debrief.example"');
    expect(zip).not.toContain('http://localhost');
  });
});
