import { createHash, randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { recordings, transcriptSegments, users } from '@/db/schema';
import { getAuth } from '@/lib/auth/server';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { getStudentContext } from '@/lib/context';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { startFakeGoogle } from '../../../tests/support/fake-google.mjs';
/* eslint-disable no-restricted-imports -- the test drives the real routes end to end */
import { GET as list } from '@/app/api/desktop/recordings/route';
import { POST as source } from '@/app/api/desktop/recordings/[id]/source/route';
import { POST as transcript } from '@/app/api/desktop/recordings/[id]/transcript/route';
import { GET as callback } from '@/app/api/drive/callback/route';
import { GET as connect } from '@/app/api/drive/connect/route';
import { POST as finish } from '@/app/api/extension/recordings/route';
import { GET as session } from '@/app/api/extension/session/route';
import { POST as startUpload } from '@/app/api/extension/uploads/route';
/* eslint-enable no-restricted-imports */
import { shareRecordingAction } from './actions';
import { recorderSeen } from './server/desktop';
import { getStudentRecordingData } from './server/queries';
import { drainAll, makeClassWorld } from './testing';

let t: TestDb;
let google: Awaited<ReturnType<typeof startFakeGoogle>>;
beforeAll(async () => {
  t = await createTestDb();
  google = await startFakeGoogle();
  await platformOn();
});
afterAll(async () => {
  await t.close();
  await google.close();
});
afterEach(() => setEnvForTests(null));

const none = { params: Promise.resolve({}) };
const post = (body: unknown, url = 'http://x/api') =>
  new Request(url, { method: 'POST', body: JSON.stringify(body) });
const data = async <T>(res: Response) => ((await res.json()) as { data: T }).data;
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.alloc(5000, 7);

async function recorded() {
  setEnvForTests({
    GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_OAUTH_BASE_URL: google.url,
    GOOGLE_API_BASE_URL: google.url,
  });
  const world = await makeClassWorld({
    features: ['scheduling', 'recording', 'attendance', 'student_portal'],
  });
  actAs(world.teacher.user);
  const out = await connect(new Request('http://x/api/drive/connect?mode=connect'), none);
  const back = await fetch(out.headers.get('location') as string, { redirect: 'manual' });
  await callback(new Request(back.headers.get('location') as string), none);
  const about = {
    clientId: crypto.randomUUID(),
    classId: world.cls.id,
    title: 'Algebra',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
  };
  const { uploadUrl } = await data<{ uploadUrl: string }>(
    await startUpload(post({ ...about, mimeType: 'video/webm', sizeBytes: video.length }), none),
  );
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-range': `bytes 0-${video.length - 1}/${video.length}` },
    body: video,
  });
  const file = (await put.json()) as { id: string };
  await finish(
    post({
      ...about,
      driveFileId: file.id,
      durationMs: 60_000,
      participants: [
        { name: 'Priya Sharma', isSelf: true, joinedMs: 0, leftMs: 60_000 },
        { name: 'Aarav Patel', joinedMs: 0, leftMs: 60_000 },
      ],
      turns: [
        { speaker: 0, startMs: 0, endMs: 20_000 },
        { speaker: 1, startMs: 21_000, endMs: 25_000 },
      ],
    }),
    none,
  );
  await drainAll();
  return world;
}

const text = {
  model: 'core',
  language: 'auto',
  durationSec: 60,
  segments: [
    {
      startSec: 18,
      endSec: 24,
      words: [
        [18, 'what'],
        [18.4, 'is'],
        [18.9, 'x?'],
        [21.5, 'x'],
        [22, 'is'],
        [22.4, 'five'],
      ],
    },
    { startSec: 40, endSec: 41, words: [[40, 'शाबाश']] },
  ],
};

describe('desktop app', () => {
  it('lists a recording, hands out its video and stores who said what, once', async () => {
    const world = await recorded();
    const waiting = await data<{
      userId: string;
      recordings: { id: string; orgId: string; title: string }[];
    }>(await list(new Request('http://x/api/desktop/recordings'), none));
    expect(waiting.userId).toBe(world.teacher.user.id);
    expect(waiting.recordings).toHaveLength(1);
    const { id, orgId } = waiting.recordings[0] as { id: string; orgId: string };
    const url = `http://x/api/desktop/recordings/${id}?org=${orgId}`;

    const src = await data<{ url: string; token: string; sizeBytes: number }>(
      await source(post({}, url), at(id)),
    );
    expect(src.sizeBytes).toBe(video.length);
    const got = await fetch(src.url, {
      headers: { authorization: `Bearer ${src.token}`, range: 'bytes=0-4999' },
    });
    expect(Buffer.from(await got.arrayBuffer()).equals(video)).toBe(true);

    // Another teacher sees nothing of it.
    actAs((await makeTeacher({ features: ['scheduling', 'recording'] })).user);
    expect(
      (await data<{ recordings: unknown[] }>(await list(new Request('http://x/api'), none))).recordings,
    ).toEqual([]);
    expect((await source(post({}, url), at(id))).status).toBeGreaterThanOrEqual(403);
    expect((await transcript(post(text, url), at(id))).status).toBeGreaterThanOrEqual(403);
    actAs(world.aarav.user);
    expect((await source(post({}, url), at(id))).status).toBeGreaterThanOrEqual(403);

    actAs(world.teacher.user);
    const saved = await transcript(post(text, url), at(id));
    expect(await data(saved)).toMatchObject({ saved: true, classId: world.cls.id });
    const again = await transcript(post({ ...text, segments: [] }, url), at(id));
    expect(await data(again)).toMatchObject({ saved: false });
    expect(await data(await source(post({}, url), at(id)))).toEqual({ done: true });
    const lines = await getDb()
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.recordingId, id))
      .orderBy(transcriptSegments.seq);
    expect(lines.map((l) => [l.speakerName, l.text])).toEqual([
      ['Priya Sharma', 'what is x?'],
      ['Aarav Patel', 'x is five'],
      ['Aarav Patel', 'शाबाश'],
    ]);
    const [rec] = await getDb().select().from(recordings).where(eq(recordings.id, id));
    expect(rec?.transcriptStatus).toBe('done');

    // Students see it after the teacher shares the recording, not before.
    actAs(world.aarav.user);
    expect((await getStudentRecordingData(await getStudentContext(), world.cls.id)).segments).toEqual([]);
    actAs(world.teacher.user);
    expect((await shareRecordingAction({ classId: world.cls.id, shared: true })).ok).toBe(true);
    actAs(world.aarav.user);
    expect((await getStudentRecordingData(await getStudentContext(), world.cls.id)).segments).toHaveLength(3);
  });

  it('remembers when the Chrome recorder was last used', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'recording'] });
    actAs(teacher.user);
    expect(await recorderSeen(teacher.user.id)).toBeNull();
    expect((await session(new Request('http://x/api/extension/session?v=1.0.1'), none)).status).toBe(200);
    expect(await recorderSeen(teacher.user.id)).toMatchObject({ version: '1.0.1' });
    // The version already in teachers' browsers doesn't send one.
    expect((await session(new Request('http://x/api/extension/session'), none)).status).toBe(200);
  });

  it('signs the app in once, only after the person agrees in their browser', async () => {
    const auth = getAuth();
    const call = (path: string, body: unknown, cookie = '') =>
      auth.handler(
        new Request(`${auth.options.baseURL}/api/auth${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: String(auth.options.baseURL), cookie },
          body: JSON.stringify(body),
        }),
      );
    const email = 'app-link@example.com';
    await auth.api.signUpEmail({ body: { name: 'App', email, password: 'correct-horse-9' } as never });
    await getDb().update(users).set({ emailVerified: true }).where(eq(users.email, email));
    const signedIn = await call('/sign-in/email', { email, password: 'correct-horse-9' });
    const cookie = signedIn.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const secret = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(secret).digest('base64url');
    expect(await (await call('/desktop/claim', { secret })).json()).toEqual({ signedIn: false });
    expect((await call('/desktop/approve', { challenge })).status).toBe(401);
    expect((await call('/desktop/approve', { challenge }, cookie)).status).toBe(200);
    // Knowing what the browser saw isn't enough.
    expect(await (await call('/desktop/claim', { secret: challenge })).json()).toEqual({ signedIn: false });
    const claimed = await call('/desktop/claim', { secret });
    expect(await claimed.json()).toEqual({ signedIn: true });
    expect(claimed.headers.getSetCookie().join()).toContain('session_token=');
    const own = claimed.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const who = await auth.api.getSession({ headers: new Headers({ cookie: own }) });
    expect(who?.user.email).toBe(email);
    expect(await (await call('/desktop/claim', { secret })).json()).toEqual({ signedIn: false });
  });
});
