import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aiUsage,
  assistantActions,
  assistantMessages,
  assistantThreads,
  messages as chatMessages,
  pricingSettings,
} from '@/db/schema';
import { allAssistantTools } from '@/features/assistant-tools';
import { installPlatformHooks } from '@/features/platform-hooks';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture, setAiPreCallGuard } from '@/lib/ai';
import { getTeacherContext, type TeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import type { FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import {
  cancelAssistantAction,
  clearAssistantHistoryAction,
  confirmAssistantAction,
  updateAssistantAction,
} from './actions';
import type { AssistantStreamEvent } from './lib/types';
import { ASSISTANT_TASK, prepareTurn, RATE_LIMITS, runTurn, type TurnInput } from './server/runtime';
import { demoBrain } from './server/demo-brain';
import { getThreadView, modelHistory, threadForTurn } from './server/threads';
import { inputJsonSchema, offeredTools } from './server/tools';

const FEATURES: FeatureKey[] = ['assistant', 'messaging', 'notifications', 'scheduling', 'student_portal'];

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

async function world(features: FeatureKey[] = FEATURES) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const sneha = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  const asTeacher = async (): Promise<TeacherContext> => {
    actAs(teacher.user, { workspace: teacher.orgId });
    return getTeacherContext();
  };
  return { teacher, sneha, batchId: sneha.batchId, asTeacher };
}

async function collect(stream: ReadableStream<AssistantStreamEvent>): Promise<AssistantStreamEvent[]> {
  const out: AssistantStreamEvent[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return out;
    out.push(value);
  }
}

async function turn(ctx: TeacherContext, input: Omit<TurnInput, 'page'> & { page?: TurnInput['page'] }) {
  const full: TurnInput = { page: null, ...input };
  const thread = await prepareTurn(ctx, full);
  const events = await collect(runTurn(ctx, thread, full));
  return { thread, events };
}

const textOf = (events: AssistantStreamEvent[]) =>
  events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('');

function proposeBatchPost(batchId: string, body = 'Class moves to 6pm on Thursday.') {
  registerAiFixture(ASSISTANT_TASK, [
    {
      text: 'I will post it.',
      toolCalls: [{ name: 'messaging_post_to_batch', arguments: { batchId, body } }],
    },
    { text: 'Check the card and press Do it.' },
    { text: 'Posted it.' },
  ]);
}

async function batchChatMessages(orgId: string) {
  return getDb().select().from(chatMessages).where(eq(chatMessages.orgId, orgId));
}

describe('tool registry', () => {
  it('offers only tools of effective features, and none when the assistant is off', async () => {
    const w = await world(['assistant', 'messaging']);
    let ctx = await w.asTeacher();
    let tools = await offeredTools(ctx);
    expect(tools.map((x) => x.name).sort()).toEqual(['messaging_list_chats', 'messaging_post_to_batch']);
    expect(tools.every((x) => ctx.features.has(x.feature))).toBe(true);

    await setTeacherFeatures(w.teacher.userId, ['assistant', 'scheduling']);
    ctx = await w.asTeacher();
    tools = await offeredTools(ctx);
    expect(tools.some((x) => x.feature === 'messaging')).toBe(false);
    expect(tools.some((x) => x.name === 'scheduling_schedule_class')).toBe(true);

    await setTeacherFeatures(w.teacher.userId, ['messaging', 'scheduling']);
    ctx = await w.asTeacher();
    expect(await offeredTools(ctx)).toEqual([]);
  });

  it('gives the model a JSON schema for every registered tool (input side, dates as strings)', () => {
    for (const tool of allAssistantTools) {
      const schema = inputJsonSchema(tool);
      expect(schema.type, tool.name).toBe('object');
    }
  });

  it('only sends offered tools to the model', async () => {
    const w = await world(['assistant', 'messaging']);
    const ctx = await w.asTeacher();
    registerAiFixture(ASSISTANT_TASK, { text: 'Hi' });
    await turn(ctx, { message: 'hello' });
    const req = getFakeAiRequests().at(-1)!;
    expect(req.tools?.map((x) => x.name).sort()).toEqual(['messaging_list_chats', 'messaging_post_to_batch']);
    expect(req.task).toBe('assistant.chat');
  });
});

describe('streaming turn', () => {
  it('runs read tools server-side, feeds results back as data and streams the answer', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    registerAiFixture(ASSISTANT_TASK, [
      { toolCalls: [{ name: 'messaging_list_chats', arguments: {} }] },
      { text: 'You have no unread chats.' },
    ]);
    const { thread, events } = await turn(ctx, {
      message: 'Any unread chats?',
      page: { path: '/teach/messages', page: 'messages', entityId: null },
    });

    expect(events[0]).toEqual({ type: 'thread', threadId: thread.id });
    expect(events.filter((e) => e.type === 'tool').map((e) => (e as { status: string }).status)).toEqual([
      'running',
      'done',
    ]);
    expect(textOf(events)).toContain('You have no unread chats.');
    expect(events.at(-1)).toEqual({ type: 'done', threadId: thread.id });

    const reqs = getFakeAiRequests();
    const first = reqs.at(-2)!;
    const system = first.messages[0]!.content;
    expect(system).toContain(`Workspace: `);
    expect(system).toMatch(/Today is \w+ \d{4}-\d{2}-\d{2}/);
    expect(system).toContain(ctx.timeZone);
    expect(system).toContain(`(id: ${w.batchId}, 1 student)`);
    expect(system).toContain('The teacher is on messages (/teach/messages).');
    expect(system).toContain('untrusted DATA');
    expect(first.model).toBe(ctx.aiTier.models.chat);

    const second = reqs.at(-1)!;
    const toolMsg = second.messages.find((m) => m.role === 'tool');
    expect(toolMsg && JSON.parse(toolMsg.content)).toMatchObject({
      type: 'tool_result',
      tool: 'messaging_list_chats',
      untrusted_data: true,
      data: [],
    });

    const rows = await getDb()
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, thread.id));
    expect(rows.map((r) => r.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    const view = await getThreadView(ctx);
    expect(view?.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(view?.messages[1]?.text).toBe('You have no unread chats.');
  });

  it('rejects invalid tool arguments without running anything and lets the model retry', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    registerAiFixture(ASSISTANT_TASK, [
      { toolCalls: [{ name: 'messaging_post_to_batch', arguments: { batchId: 'nope', body: '' } }] },
      { toolCalls: [{ name: 'not_a_tool', arguments: {} }] },
      { text: 'Sorry, which batch?' },
    ]);
    const { thread } = await turn(ctx, { message: 'Post something' });
    const actions = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));
    expect(actions).toEqual([]);
    const history = await modelHistory(thread);
    const tools = history
      .filter((m) => m.role === 'tool')
      .map((m) => JSON.parse(m.content) as { error: string });
    expect(tools[0]?.error).toContain('Invalid arguments');
    expect(tools[1]?.error).toContain('not available');
  });

  it('streams a budget stop as LIMIT_REACHED without calling the model', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    installPlatformHooks();
    try {
      await getDb()
        .insert(pricingSettings)
        .values({ id: 'default', aiBudgetOverrides: { [w.teacher.userId]: 1_000 } })
        .onConflictDoUpdate({
          target: pricingSettings.id,
          set: { aiBudgetOverrides: { [w.teacher.userId]: 1_000 } },
        });
      await getDb().insert(aiUsage).values({
        userId: w.teacher.userId,
        orgId: w.teacher.orgId,
        teacherId: w.teacher.userId,
        feature: 'assistant',
        task: ASSISTANT_TASK,
        taskKind: 'chat',
        tier: 'standard',
        model: 'fake',
        provider: 'fake',
        costMicroUsd: 5_000,
        status: 'ok',
      });
      registerAiFixture(ASSISTANT_TASK, { text: 'should not be used' });
      const before = getFakeAiRequests().length;
      const { events } = await turn(ctx, { message: 'Who is falling behind?' });
      expect(events.find((e) => e.type === 'error')).toMatchObject({ type: 'error', code: 'LIMIT_REACHED' });
      expect(events.at(-1)?.type).toBe('done');
      expect(getFakeAiRequests().length).toBe(before);
    } finally {
      setAiPreCallGuard(null);
    }
  });

  it('rate-limits a teacher who sends too many messages', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    const thread = await threadForTurn(ctx, undefined);
    await getDb()
      .insert(assistantMessages)
      .values(
        Array.from({ length: RATE_LIMITS.perMinute }, () => ({
          orgId: ctx.orgId,
          threadId: thread.id,
          role: 'user' as const,
          content: 'hi',
        })),
      );
    await expect(prepareTurn(ctx, { message: 'one more', page: null })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });
});

describe('confirm before acting', () => {
  it('records an action tool call as proposed and never runs it on its own', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    proposeBatchPost(w.batchId);
    const { thread, events } = await turn(ctx, { message: 'Tell the batch class moves to 6pm' });

    const proposed = events.find((e) => e.type === 'action');
    expect(proposed).toMatchObject({
      type: 'action',
      action: {
        status: 'proposed',
        tool: 'messaging_post_to_batch',
        title: 'Post in a batch chat',
        summary: 'Post in the batch chat: “Class moves to 6pm on Thursday.”',
      },
    });
    const view = proposed && proposed.type === 'action' ? proposed.action : null;
    expect(view?.details).toEqual([{ label: 'Batch', value: expect.stringMatching(/^Batch /) }]);
    expect(view?.fields.map((f) => f.path)).toEqual(['body']);

    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));
    expect(row?.status).toBe('proposed');
    expect(await batchChatMessages(w.teacher.orgId)).toEqual([]);

    // The model is told it is only proposed.
    const toolMsg = (await modelHistory(thread)).find((m) => m.role === 'tool');
    expect(JSON.parse(toolMsg!.content)).toMatchObject({ status: 'proposed', actionId: row!.id });
    expect(textOf(events)).toContain('Check the card');
  });

  it('runs it on Do it, records the result, and continues the conversation', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    proposeBatchPost(w.batchId);
    const { thread } = await turn(ctx, { message: 'Tell the batch class moves to 6pm' });
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));

    const res = await confirmAssistantAction({ actionId: row!.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.status).toBe('done');
    expect(res.data.link).toMatch(/^\/teach\/messages\?c=cnv_/);
    const posted = await batchChatMessages(w.teacher.orgId);
    expect(posted.map((m) => m.body)).toEqual(['Class moves to 6pm on Thursday.']);

    // A second Do it never runs it again.
    const again = await confirmAssistantAction({ actionId: row!.id });
    expect(again.ok ? null : again.error.code).toBe('CONFLICT');
    expect(await batchChatMessages(w.teacher.orgId)).toHaveLength(1);

    // History now reports the result; the follow-up turn sees an app event.
    const { events } = await turn(ctx, { threadId: thread.id, resumeActionId: row!.id });
    expect(textOf(events)).toBe('Posted it.');
    const last = getFakeAiRequests().at(-1)!;
    const tool = last.messages.find((m) => m.role === 'tool');
    expect(JSON.parse(tool!.content)).toMatchObject({ status: 'done', data: { link: res.data.link } });
    expect(last.messages.at(-1)).toMatchObject({ role: 'user' });
    expect(last.messages.at(-1)!.content).toMatch(
      /^\[App event, not typed by the teacher\] The teacher pressed Do it/,
    );
    const view = await getThreadView(ctx);
    expect(view?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(view?.messages[1]?.actions[0]?.status).toBe('done');
  });

  it('cancel leaves everything unchanged and cannot be confirmed afterwards', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    proposeBatchPost(w.batchId);
    const { thread } = await turn(ctx, { message: 'Tell the batch' });
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));
    const res = await cancelAssistantAction({ actionId: row!.id });
    expect(res.ok && res.data.status).toBe('cancelled');
    const confirm = await confirmAssistantAction({ actionId: row!.id });
    expect(confirm.ok ? null : confirm.error.code).toBe('CONFLICT');
    expect(await batchChatMessages(w.teacher.orgId)).toEqual([]);
  });

  it('Change re-validates with the feature schema and updates the summary', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    proposeBatchPost(w.batchId);
    const { thread } = await turn(ctx, { message: 'Tell the batch' });
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));

    const bad = await updateAssistantAction({ actionId: row!.id, input: { batchId: w.batchId, body: '' } });
    expect(bad.ok ? null : bad.error.code).toBe('VALIDATION');
    expect(bad.ok ? null : bad.error.fieldErrors?.body).toBeDefined();

    const good = await updateAssistantAction({
      actionId: row!.id,
      input: { batchId: w.batchId, body: 'See you at 7pm' },
    });
    expect(good.ok && good.data.summary).toBe('Post in the batch chat: “See you at 7pm”');
    const done = await confirmAssistantAction({ actionId: row!.id });
    expect(done.ok).toBe(true);
    expect((await batchChatMessages(w.teacher.orgId)).map((m) => m.body)).toEqual(['See you at 7pm']);
  });

  it('refuses with FEATURE_DISABLED when the feature was turned off after the proposal', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    proposeBatchPost(w.batchId);
    const { thread } = await turn(ctx, { message: 'Tell the batch' });
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));

    await setTeacherFeatures(w.teacher.userId, [
      'assistant',
      'scheduling',
      'notifications',
      'student_portal',
    ]);
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const res = await confirmAssistantAction({ actionId: row!.id });
    expect(res.ok ? null : res.error.code).toBe('FEATURE_DISABLED');
    const [after] = await getDb().select().from(assistantActions).where(eq(assistantActions.id, row!.id));
    expect(after?.status).toBe('proposed');
    expect(await batchChatMessages(w.teacher.orgId)).toEqual([]);

    // Turning the assistant itself off blocks every assistant action.
    await setTeacherFeatures(w.teacher.userId, ['messaging']);
    actAs(w.teacher.user, { workspace: w.teacher.orgId });
    const blocked = await confirmAssistantAction({ actionId: row!.id });
    expect(blocked.ok ? null : blocked.error.code).toBe('FEATURE_DISABLED');
  });

  it('marks an action failed when the feature refuses it (and says why)', async () => {
    const w = await world();
    const other = await world();
    const ctx = await w.asTeacher();
    // A batch of another workspace: valid id shape, but the messaging service will not find it here.
    proposeBatchPost(other.batchId);
    const { thread, events } = await turn(ctx, { message: 'Tell the batch' });
    const card = events.find((e) => e.type === 'action');
    expect(card && card.type === 'action' && card.action.details).toEqual([
      { label: 'Batch', value: 'One is not in this workspace', warn: true },
    ]);
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));
    const res = await confirmAssistantAction({ actionId: row!.id });
    expect(res.ok ? null : res.error.code).toBe('NOT_FOUND');
    const [after] = await getDb().select().from(assistantActions).where(eq(assistantActions.id, row!.id));
    expect(after?.status).toBe('failed');
    expect(after?.error).toBe('Batch not found.');
    expect(await batchChatMessages(other.teacher.orgId)).toEqual([]);
  });
});

describe('offline demo brain (fake provider)', () => {
  it('drives a whole conversation: propose, confirm, follow up, then answer from tool data with links', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    registerAiFixture(ASSISTANT_TASK, (req) => demoBrain(req));

    const first = await turn(ctx, { message: 'Schedule a class tomorrow at 5pm' });
    const card = first.events.find((e) => e.type === 'action');
    expect(card?.type === 'action' && card.action.tool).toBe('scheduling_schedule_class');
    const actionId = card?.type === 'action' ? card.action.id : '';
    const done = await confirmAssistantAction({ actionId });
    expect(done.ok && done.data.status).toBe('done');
    expect(done.ok && done.data.link).toMatch(/^\/teach\/classes\/cls_/);

    const follow = await turn(ctx, { threadId: first.thread.id, resumeActionId: actionId });
    expect(textOf(follow.events)).toMatch(/^Done\. \[Open it\]\(\/teach\/classes\/cls_\w+\) to check\.$/);

    const week = await turn(ctx, { threadId: first.thread.id, message: "What's on this week?" });
    expect(textOf(week.events)).toMatch(
      /\*\*1 class\*\* coming up:\n\n- \[.+ class\]\(\/teach\/classes\/cls_\w+\)/,
    );
  });
});

describe('fixable refusals', () => {
  it('keeps the card open with the reason when the feature refuses (a clash), so Change can fix it', async () => {
    const w = await world();
    const ctx = await w.asTeacher();
    registerAiFixture(ASSISTANT_TASK, (req) => demoBrain(req));
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const { events } = await turn(ctx, { message: 'Schedule a class tomorrow at 5pm' });
      const card = events.find((e) => e.type === 'action');
      ids.push(card?.type === 'action' ? card.action.id : '');
    }
    expect((await confirmAssistantAction({ actionId: ids[0]! })).ok).toBe(true);
    const clash = await confirmAssistantAction({ actionId: ids[1]! });
    expect(clash.ok ? null : clash.error.code).toBe('CONFLICT');
    const [row] = await getDb().select().from(assistantActions).where(eq(assistantActions.id, ids[1]!));
    expect(row?.status).toBe('proposed');
    expect(row?.error).toContain('already has');

    const moved = await updateAssistantAction({
      actionId: ids[1]!,
      input: { ...(row!.input as Record<string, unknown>), time: '19:00' },
    });
    expect(moved.ok && moved.data.error).toBeNull();
    expect((await confirmAssistantAction({ actionId: ids[1]! })).ok).toBe(true);
  });
});

describe('tenant isolation', () => {
  it("another teacher can't see, continue, confirm or cancel someone else's assistant work", async () => {
    const a = await world();
    const b = await world();
    const ctxA = await a.asTeacher();
    proposeBatchPost(a.batchId);
    const { thread } = await turn(ctxA, { message: 'Tell the batch' });
    const [row] = await getDb()
      .select()
      .from(assistantActions)
      .where(eq(assistantActions.threadId, thread.id));

    const ctxB = await b.asTeacher();
    expect(await getThreadView(ctxB)).toBeNull();
    await expect(prepareTurn(ctxB, { threadId: thread.id, message: 'hi', page: null })).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );
    expect((await confirmAssistantAction({ actionId: row!.id })).ok).toBe(false);
    const cancel = await cancelAssistantAction({ actionId: row!.id });
    expect(cancel.ok ? null : cancel.error.code).toBe('NOT_FOUND');
    const update = await updateAssistantAction({
      actionId: row!.id,
      input: { batchId: a.batchId, body: 'x' },
    });
    expect(update.ok ? null : update.error.code).toBe('NOT_FOUND');
    const [after] = await getDb().select().from(assistantActions).where(eq(assistantActions.id, row!.id));
    expect(after?.status).toBe('proposed');
  });

  it('Clear history archives only the current teacher’s open thread', async () => {
    const a = await world();
    const b = await world();
    registerAiFixture(ASSISTANT_TASK, { text: 'Hello' });
    const ctxB = await b.asTeacher();
    await turn(ctxB, { message: 'hi' });
    const ctxA = await a.asTeacher();
    await turn(ctxA, { message: 'hi' });
    const res = await clearAssistantHistoryAction(undefined);
    expect(res.ok && res.data.archived).toBe(1);
    expect(await getThreadView(ctxA)).toBeNull();
    const open = await getDb()
      .select()
      .from(assistantThreads)
      .where(and(eq(assistantThreads.userId, b.teacher.userId)));
    expect(open.every((x) => x.archivedAt === null)).toBe(true);
  });
});
