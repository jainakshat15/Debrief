import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { jobs, organizations } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { AppError, validation } from '@/lib/errors';
import { disableUser, makeInstitute, makeTeacher, platformOn } from '@/lib/testing';
import { addMember, removeMemberRole } from '@/lib/tenancy';
import { createJobRegistry, defineJob } from './define';
import { enqueue, runDueJobsOnActivity, setJobRegistry } from './queue';
import { claimJobs, drainJobs, reapStuckJobs, runWorker } from './runner';
import { createScheduler, defineSchedule, scheduleDedupeKey } from './schedule';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await getDb().delete(jobs);
});

const seen: string[] = [];
const ok = defineJob({
  name: 'test.ok',
  schema: z.object({ v: z.string() }),
  handler: async ({ v }) => {
    seen.push(v);
    return { echoed: v };
  },
});
let flakyCalls = 0;
const flaky = defineJob({
  name: 'test.flaky',
  schema: z.object({}),
  maxAttempts: 3,
  backoff: () => 0,
  handler: async () => {
    flakyCalls += 1;
    if (flakyCalls < 3) throw new Error('transient');
    return 'finally';
  },
});
const permanent = defineJob({
  name: 'test.permanent',
  schema: z.object({}),
  backoff: () => 0,
  handler: async () => {
    throw validation({ x: ['bad'] });
  },
});
const gated = defineJob({
  name: 'test.gated',
  feature: 'summaries',
  schema: z.object({}),
  handler: async () => 'ran',
});
const slow = defineJob({
  name: 'test.slow',
  schema: z.object({}),
  timeoutMs: 50,
  maxAttempts: 1,
  handler: async (_p, ctx) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 5000);
      ctx.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new AppError('EXTERNAL_SERVICE', { message: 'aborted' }));
      });
    }),
});
const cleanup = defineJob({
  name: 'test.cleanup',
  feature: 'summaries',
  alwaysRun: true,
  schema: z.object({}),
  handler: async () => 'cleaned',
});
const registry = createJobRegistry([ok, flaky, permanent, gated, slow, cleanup]);

async function row(id: string) {
  const [r] = await getDb().select().from(jobs).where(eq(jobs.id, id));
  return r;
}

describe('job queue', () => {
  it('enqueues, validates payloads and dedupes by key', async () => {
    const a = await enqueue(ok, { v: 'a' }, { dedupeKey: 'k1' });
    const b = await enqueue(ok, { v: 'b' }, { dedupeKey: 'k1' });
    expect(a.deduped).toBe(false);
    expect(b).toEqual({ id: a.id, deduped: true });
    // @ts-expect-error — wrong payload type is a compile error
    await expect(enqueue(ok, { v: 1 })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await getDb().$count(jobs)).toBe(1);
  });

  it('drains due jobs and records results', async () => {
    seen.length = 0;
    const j = await enqueue(ok, { v: 'hello' });
    const future = await enqueue(ok, { v: 'later' }, { delayMs: 60_000 });
    const stats = await drainJobs(registry);
    expect(stats).toMatchObject({ claimed: 1, succeeded: 1 });
    expect(seen).toEqual(['hello']);
    expect(await row(j.id)).toMatchObject({ status: 'succeeded', attempts: 1, result: { echoed: 'hello' } });
    expect((await row(future.id))?.status).toBe('queued');
  });

  it('retries with backoff until success', async () => {
    flakyCalls = 0;
    const j = await enqueue(flaky, {});
    await drainJobs(registry, { max: 1 });
    expect(await row(j.id)).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: expect.stringContaining('transient'),
    });
    await drainJobs(registry);
    expect(await row(j.id)).toMatchObject({ status: 'succeeded', attempts: 3, lastError: null });
  });

  it('dead-letters permanent errors and exhausted retries', async () => {
    const p = await enqueue(permanent, {});
    await drainJobs(registry);
    expect(await row(p.id)).toMatchObject({ status: 'dead', attempts: 1 });

    flakyCalls = -10;
    const f = await enqueue(flaky, {});
    for (let i = 0; i < 4; i++) await drainJobs(registry);
    expect(await row(f.id)).toMatchObject({ status: 'dead', attempts: 3 });
  });

  it('skips jobs whose feature is off for the owning teacher', async () => {
    const teacher = await makeTeacher({ features: ['scheduling', 'recording'] });
    await platformOn(['scheduling', 'recording', 'summaries']);
    const off = await enqueue(gated, {}, { teacherId: teacher.userId, orgId: teacher.orgId });
    await drainJobs(registry);
    expect((await row(off.id))?.status).toBe('skipped');

    const entitled = await makeTeacher({ features: ['scheduling', 'recording', 'summaries'] });
    const on = await enqueue(gated, {}, { teacherId: entitled.userId, orgId: entitled.orgId });
    await drainJobs(registry);
    expect(await row(on.id)).toMatchObject({ status: 'succeeded', result: 'ran' });
  });

  it('skips work for teachers who lost access (left, disabled, institute suspended); alwaysRun jobs still run', async () => {
    await platformOn(['scheduling', 'recording', 'summaries']);
    const owner = await makeTeacher();
    const { orgId } = await makeInstitute(owner.userId);
    const left = await makeTeacher({ features: ['scheduling', 'recording', 'summaries'] });
    await addMember(orgId, left.userId, 'teacher');
    const disabled = await makeTeacher({ features: ['scheduling', 'recording', 'summaries'] });
    await addMember(orgId, disabled.userId, 'teacher');
    const stays = await makeTeacher({ features: ['scheduling', 'recording', 'summaries'] });
    await addMember(orgId, stays.userId, 'teacher');

    const before = await enqueue(gated, {}, { teacherId: left.userId, orgId });
    await drainJobs(registry);
    expect((await row(before.id))?.status).toBe('succeeded');

    await removeMemberRole(orgId, left.userId, 'teacher');
    await disableUser(disabled.userId);
    const a = await enqueue(gated, {}, { teacherId: left.userId, orgId });
    const b = await enqueue(gated, {}, { teacherId: disabled.userId, orgId });
    const featureless = await enqueue(ok, { v: 'x' }, { teacherId: left.userId, orgId });
    const c = await enqueue(gated, {}, { teacherId: stays.userId, orgId });
    const d = await enqueue(cleanup, {}, { teacherId: left.userId, orgId });
    await drainJobs(registry);
    expect(await row(a.id)).toMatchObject({ status: 'skipped', result: { skipped: 'no_access' } });
    expect((await row(b.id))?.status).toBe('skipped');
    expect((await row(featureless.id))?.status).toBe('skipped');
    expect((await row(c.id))?.status).toBe('succeeded');
    expect(await row(d.id)).toMatchObject({ status: 'succeeded', result: 'cleaned' });

    await getDb().update(organizations).set({ status: 'suspended' }).where(eq(organizations.id, orgId));
    const e = await enqueue(gated, {}, { teacherId: stays.userId, orgId });
    await drainJobs(registry);
    expect(await row(e.id)).toMatchObject({ status: 'skipped', result: { skipped: 'no_access' } });
  });

  it('times out long handlers', async () => {
    const j = await enqueue(slow, {});
    await drainJobs(registry);
    expect(await row(j.id)).toMatchObject({
      status: 'dead',
      lastError: expect.stringMatching(/timed out|aborted/i),
    });
  });

  it('dead-letters unknown payloads and only claims registered names', async () => {
    const bad = await enqueue('test.ok', { v: 42 });
    const unknown = await enqueue('nobody.handles', {});
    await drainJobs(registry);
    expect((await row(bad.id))?.status).toBe('dead');
    expect((await row(unknown.id))?.status).toBe('queued');
  });

  it('claims with SKIP LOCKED (no double claims) and reaps stuck jobs', async () => {
    for (let i = 0; i < 4; i++) await enqueue(ok, { v: String(i) });
    const [a, b] = await Promise.all([claimJobs(registry, 'w1', 3), claimJobs(registry, 'w2', 3)]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(4);
    const reaped = await reapStuckJobs(-1);
    expect(reaped).toBe(4);
    expect((await row(ids[0]!))?.status).toBe('failed');
  });

  it('runWorker processes jobs and stops gracefully', async () => {
    seen.length = 0;
    await enqueue(ok, { v: 'w' });
    const controller = new AbortController();
    const done = runWorker(registry, { signal: controller.signal, pollMs: 20, concurrency: 2 });
    for (let i = 0; i < 100 && !seen.includes('w'); i++) await new Promise((r) => setTimeout(r, 20));
    controller.abort();
    await done;
    expect(seen).toContain('w');
  });
});

describe('schedule registry', () => {
  const daily = defineSchedule({
    job: ok,
    cron: '0 18 * * *',
    timeZone: 'Asia/Kolkata',
    payload: (firesAt) => ({ v: firesAt.toISOString() }),
  });

  it('queues the next run once per period, however often and from however many processes it ticks', async () => {
    const now = new Date('2026-11-14T05:00:00Z');
    const a = createScheduler([daily], registry);
    const b = createScheduler([daily], registry);
    expect(await a.tick(now)).toBe(1);
    expect(await a.tick(now)).toBe(0);
    expect(await b.tick(new Date(now.getTime() + 60_000))).toBe(0);
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'test.ok'));
    expect(queued).toHaveLength(1);
    expect(queued[0]?.runAt.toISOString()).toBe('2026-11-14T12:30:00.000Z');
    expect(queued[0]?.dedupeKey).toBe(scheduleDedupeKey(daily, new Date('2026-11-14T12:30:00Z')));
    expect(queued[0]?.payload).toEqual({ v: '2026-11-14T12:30:00.000Z' });

    // Once the run time has passed, the following period is queued.
    expect(await a.tick(new Date('2026-11-14T12:31:00Z'))).toBe(1);
    expect(await getDb().select().from(jobs).where(eq(jobs.name, 'test.ok'))).toHaveLength(2);
  });

  it('drainJobs ticks the scheduler before draining', async () => {
    const scheduler = createScheduler([daily], registry);
    await drainJobs(registry, { scheduler });
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'test.ok'));
    expect(queued).toHaveLength(1);
    expect(queued[0]?.status).toBe('queued');
    expect(queued[0]!.runAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects bad definitions', () => {
    expect(() => defineSchedule({ job: ok, cron: '0 25 * * *' })).toThrow(/hour/);
    expect(() => defineSchedule({ job: ok, cron: '0 1 * * *', timeZone: 'Mars/Base' })).toThrow(/time zone/);
    expect(() => defineSchedule({ job: ok, cron: '0 1 * * *' })).toThrow(/payload/);
    expect(() => createScheduler([daily, daily])).toThrow(/Duplicate/);
    expect(() => createScheduler([daily], createJobRegistry([flaky]))).toThrow(/not in the job registry/);
  });
});

describe('on Vercel (no worker, no timer)', () => {
  it('runs due jobs after a signed-in request, at most once a minute', async () => {
    let drains = 0;
    setJobRegistry(createJobRegistry([]), async () => {
      drains += 1;
    });
    try {
      const now = Date.now();
      runDueJobsOnActivity(now); // not on Vercel: the worker or the timer does it
      setEnvForTests({ VERCEL: '1', JOBS_INLINE: 'true' });
      runDueJobsOnActivity(now);
      runDueJobsOnActivity(now + 30_000);
      await new Promise((r) => setTimeout(r, 60));
      expect(drains).toBe(1);
      runDueJobsOnActivity(now + 61_000);
      await new Promise((r) => setTimeout(r, 60));
      expect(drains).toBe(2);
    } finally {
      setEnvForTests(null);
      setJobRegistry(createJobRegistry([]), null);
    }
  });
});
