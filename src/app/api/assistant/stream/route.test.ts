import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSSEParser } from '@/features/assistant/lib/sse';
import type { AssistantStreamEvent } from '@/features/assistant/lib/types';
import { clearAiFixtures, registerAiFixture } from '@/lib/ai';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { GET as getThread } from '../thread/route';
import { POST } from './route';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  actAs(null);
  clearAiFixtures();
});

const params = { params: Promise.resolve({}) };
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/assistant/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params,
  );

async function readEvents(res: Response): Promise<AssistantStreamEvent[]> {
  const events: AssistantStreamEvent[] = [];
  const parser = createSSEParser((e) => events.push(e));
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parser.feed(value);
  }
  parser.end();
  return events;
}

async function teacher(features = ['assistant', 'messaging'] as const) {
  const tc = await makeTeacher({ features: [...features], name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: tc.orgId, teacherId: tc.userId });
  actAs(tc.user, { workspace: tc.orgId });
  return { ...tc, batchId: s.batchId };
}

describe('POST /api/assistant/stream', () => {
  it('streams a tool-calling turn with the fake AI as Server-Sent Events', async () => {
    const tc = await teacher();
    registerAiFixture('assistant.chat', [
      {
        text: 'Here is the post.',
        toolCalls: [{ name: 'messaging_post_to_batch', arguments: { batchId: tc.batchId, body: 'Hi all' } }],
      },
      { text: ' Press Do it to send it.' },
    ]);
    const res = await post({
      message: 'Post "Hi all" to my batch',
      page: { path: '/teach', page: 'dashboard', entityId: null },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const events = await readEvents(res);
    expect(events[0]?.type).toBe('thread');
    expect(events.at(-1)?.type).toBe('done');
    expect(events.filter((e) => e.type === 'action')).toHaveLength(1);
    const text = events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('');
    expect(text).toBe('Here is the post. \n\nPress Do it to send it.');
    const action = events.find((e) => e.type === 'action');
    expect(action?.type === 'action' && action.action.status).toBe('proposed');

    const thread = await getThread(new Request('http://localhost/api/assistant/thread'), params);
    const body = (await thread.json()) as { ok: boolean; data: { thread: { messages: { role: string }[] } } };
    expect(body.ok).toBe(true);
    expect(body.data.thread.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('returns JSON errors before streaming: validation, unknown thread, feature off, signed out', async () => {
    const tc = await teacher();
    expect((await post({ page: null })).status).toBe(422);
    expect((await post({ message: 'x'.repeat(5000), page: null })).status).toBe(422);
    expect(
      (await post({ message: 'hi', page: { path: 'evil', page: 'class', entityId: null } })).status,
    ).toBe(422);
    const missing = await post({ threadId: 'ath_01jd3abcdefghjkmnpqrstvwxy', message: 'hi', page: null });
    expect(missing.status).toBe(404);

    await setTeacherFeatures(tc.userId, ['messaging']);
    actAs(tc.user, { workspace: tc.orgId });
    const off = await post({ message: 'hi', page: null });
    expect(off.status).toBe(403);
    expect(((await off.json()) as { error: { code: string } }).error.code).toBe('FEATURE_DISABLED');
    expect((await getThread(new Request('http://localhost/api/assistant/thread'), params)).status).toBe(403);

    actAs(null);
    expect((await post({ message: 'hi', page: null })).status).toBe(401);
  });
});
