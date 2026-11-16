import fs from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assistantToolsFor } from '@/features/assistant-tools';
import { jobRegistry } from '@/features/jobs';
import { featureManifests, getContributions, getNav, loadAssistantToolsFor } from '@/features/registry';
import { jobs, orgFeaturePolicies } from '@/db/schema';
import { describeAction, type ActionInfo } from '@/lib/actions';
import { getDb } from '@/lib/db';
import { setEnvForTests } from '@/lib/env';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { resolveEffectiveFeatures } from '@/lib/features/engine';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { studentSide } from '@/lib/features/resolve';
import { drainJobs } from '@/lib/jobs';
import { notify } from '@/lib/notifications';
import { describeRoute, type RouteInfo } from '@/lib/routes';
import { addMember, setTeacherFeatures } from '@/lib/tenancy';
import { actAs, makeInstitute, makeStudent, makeTeacher, makeUser, platformOn } from '@/lib/testing';

/**
 * The feature matrix and the authorization sweep, driven by the registry instead of hand-written lists:
 * every server action (`defineAction`) and route handler (`defineRoute`) in the app is enumerated, and for each of the
 * 18 features we switch it off at the platform, the institute and the teacher, and assert the gate holds everywhere a
 * test can reach without a browser: actions, routes, jobs, notifications, assistant tools, nav and UI contributions.
 * The browser half (nav item gone, pages show the off state, student side gone, data back) is
 * tests/e2e/feature-matrix.global.spec.ts.
 */

type AnyFn = (...args: unknown[]) => unknown;
interface FoundAction {
  file: string;
  exportName: string;
  fn: AnyFn;
  info: ActionInfo;
}
interface FoundRoute {
  file: string;
  method: string;
  fn: AnyFn;
  info: RouteInfo;
}

const actionModules = {
  ...import.meta.glob('/src/features/**/actions.ts', { eager: true }),
  ...import.meta.glob('/src/features/**/*-actions.ts', { eager: true }),
  ...import.meta.glob('/src/features/**/actions/*.ts', { eager: true }),
} as Record<string, Record<string, unknown>>;
const routeModules = import.meta.glob('/src/app/**/route.ts', { eager: true }) as Record<
  string,
  Record<string, unknown>
>;

const ACTIONS: FoundAction[] = Object.entries(actionModules).flatMap(([file, mod]) =>
  Object.entries(mod).flatMap(([exportName, value]) => {
    const info = describeAction(value);
    return info ? [{ file, exportName, fn: value as AnyFn, info }] : [];
  }),
);
const ROUTES: FoundRoute[] = Object.entries(routeModules).flatMap(([file, mod]) =>
  ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].flatMap((method) => {
    const info = describeRoute(mod[method]);
    return info ? [{ file, method, fn: mod[method] as AnyFn, info }] : [];
  }),
);

/** Better Auth's own handler is the only route not built with defineRoute (it does its own auth). */
const NON_WRAPPED_ROUTES = new Set(['/src/app/api/auth/[...all]/route.ts']);

const featureOfFile = (file: string): string | null => {
  const m = /^\/src\/features\/([^/]+)\//.exec(file);
  return m?.[1] ?? null;
};

type Result = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };
const call = async (a: FoundAction, input: unknown): Promise<Result> => (await a.fn(input)) as Result;
const codeOf = (r: Result) => (r.ok ? 'OK' : r.error.code);

/** Every transitive dependant of `key` (features that need it), including itself. */
function withDependants(key: FeatureKey): Set<FeatureKey> {
  const out = new Set<FeatureKey>([key]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const k of FEATURE_KEYS) {
      if (out.has(k)) continue;
      if (FEATURE_CATALOG[k].dependsOn.some((d) => out.has(d))) {
        out.add(k);
        grew = true;
      }
    }
  }
  return out;
}

let t: TestDb;
let admin: Awaited<ReturnType<typeof makeUser>>;
let owner: Awaited<ReturnType<typeof makeTeacher>>;
let teacher: Awaited<ReturnType<typeof makeTeacher>>;
let student: Awaited<ReturnType<typeof makeStudent>>;
let instituteId: string;
let otherInstituteId: string;

beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
  admin = await makeUser({ platformRole: 'admin' });
  owner = await makeTeacher({ features: FEATURE_KEYS });
  ({ orgId: instituteId } = await makeInstitute(owner.userId));
  teacher = await makeTeacher({ features: FEATURE_KEYS });
  await addMember(instituteId, teacher.userId, 'teacher');
  student = await makeStudent({ orgId: instituteId, teacherId: teacher.userId });
  const stranger = await makeTeacher({ features: FEATURE_KEYS });
  ({ orgId: otherInstituteId } = await makeInstitute(stranger.userId));
}, 120_000);

afterAll(async () => {
  await t.close();
});

/** Back to "everything on everywhere" before each case. */
beforeEach(async () => {
  await platformOn();
  await getDb().delete(orgFeaturePolicies).where(eq(orgFeaturePolicies.orgId, instituteId));
  await setTeacherFeatures(teacher.userId, FEATURE_KEYS);
});

const LEVELS = ['platform', 'institute', 'teacher'] as const;
type Level = (typeof LEVELS)[number];

async function switchOff(key: FeatureKey, level: Level) {
  if (level === 'platform') await platformOn([key], 'off');
  if (level === 'institute') {
    await getDb()
      .insert(orgFeaturePolicies)
      .values({ orgId: instituteId, featureKey: key, allowed: false })
      .onConflictDoUpdate({
        target: [orgFeaturePolicies.orgId, orgFeaturePolicies.featureKey],
        set: { allowed: false },
      });
  }
  if (level === 'teacher') {
    await setTeacherFeatures(
      teacher.userId,
      FEATURE_KEYS.filter((k) => k !== key),
    );
  }
}

/** Signs in as the right person for an auth kind (teacher/student/admin/owner), in the institute. */
function actFor(auth: ActionInfo['auth'] | RouteInfo['auth']) {
  if (auth === 'student') actAs(student.user);
  else if (auth === 'admin') actAs(admin);
  else if (auth === 'institute-admin') actAs(owner.user, { workspace: instituteId });
  else actAs(teacher.user, { workspace: instituteId });
}

/** Input that gets past auth for every kind: institute-admin actions read `orgId` from the input. */
const probeInput = () => ({ orgId: instituteId });

describe('enumeration', () => {
  it('finds every defineAction in the code base', () => {
    const declared = countMatches('src/features', /\bdefineAction\(/g, /\.test\.tsx?$/);
    // proposals.ts mentions defineAction in a comment; actions defined elsewhere would be missed by the globs.
    const commentOnly = 1;
    expect(ACTIONS.length).toBeGreaterThan(150);
    expect(ACTIONS.length).toBe(declared - commentOnly);
  });

  it('finds every route handler, and all but Better Auth use defineRoute', () => {
    const files = Object.keys(routeModules);
    expect(files.length).toBeGreaterThanOrEqual(11);
    for (const file of files) {
      if (NON_WRAPPED_ROUTES.has(file)) continue;
      expect(
        ROUTES.some((r) => r.file === file),
        `${file} must export handlers built with defineRoute`,
      ).toBe(true);
    }
  });

  it('every action in a feature folder is gated by that feature', () => {
    const wrong = ACTIONS.filter((a) => {
      const folder = featureOfFile(a.file);
      if (!folder || folder.startsWith('_')) return false;
      return a.info.feature !== folder;
    }).map((a) => `${a.file}#${a.exportName} feature=${String(a.info.feature)}`);
    expect(wrong).toEqual([]);
  });

  // The Recall webhook is not listed: it has no caller identity, and the job it queues re-checks the owning teacher.
  it('every feature route that serves a signed-in user is gated by a feature', () => {
    const ungated = ROUTES.filter(
      (r) => /\/(messaging|notifications|assistant)\//.test(r.file) && !r.info.feature,
    );
    expect(ungated).toEqual([]);
  });
});

describe('authorization: signed-out and wrong-role callers', () => {
  it('every non-public action refuses a signed-out caller before reading its input', async () => {
    const leaks: string[] = [];
    for (const a of ACTIONS) {
      if (a.info.auth === 'public') continue;
      actAs(null);
      const r = await call(a, probeInput());
      if (codeOf(r) !== 'UNAUTHENTICATED') leaks.push(`${a.info.name}: ${codeOf(r)}`);
    }
    expect(leaks).toEqual([]);
  });

  it('every route that needs a user refuses a signed-out caller', async () => {
    setEnvForTests({ CRON_SECRET: 'a-cron-secret-for-tests-0123456789' });
    const leaks: string[] = [];
    for (const r of ROUTES) {
      if (r.info.auth === 'none' || r.info.auth === 'public') continue;
      actAs(null);
      const res = (await r.fn(routeRequest(r.method), { params: Promise.resolve(routeParams) })) as Response;
      if (res.status !== 401) leaks.push(`${r.info.name}: ${res.status}`);
    }
    setEnvForTests(null);
    expect(leaks).toEqual([]);
  });

  it('admin actions and routes are invisible (404) to teachers and students', async () => {
    const leaks: string[] = [];
    for (const who of [teacher.user, student.user]) {
      for (const a of ACTIONS.filter((x) => x.info.auth === 'admin')) {
        actAs(who, { workspace: instituteId });
        const code = codeOf(await call(a, probeInput()));
        if (code !== 'NOT_FOUND') leaks.push(`${a.info.name} as ${who.name}: ${code}`);
      }
      for (const r of ROUTES.filter((x) => x.info.auth === 'admin')) {
        actAs(who, { workspace: instituteId });
        const res = (await r.fn(routeRequest(r.method), {
          params: Promise.resolve(routeParams),
        })) as Response;
        if (res.status !== 404) leaks.push(`${r.info.name} as ${who.name}: ${res.status}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('teacher actions refuse students, and student actions refuse teachers', async () => {
    const leaks: string[] = [];
    for (const a of ACTIONS) {
      if (a.info.auth === 'teacher') {
        actAs(student.user);
        const code = codeOf(await call(a, probeInput()));
        if (!['FORBIDDEN', 'NOT_FOUND'].includes(code)) leaks.push(`${a.info.name} as student: ${code}`);
      }
      if (a.info.auth === 'student') {
        // A teacher with no student enrolment anywhere.
        actAs(owner.user, { workspace: instituteId });
        const code = codeOf(await call(a, probeInput()));
        if (!['FORBIDDEN', 'NOT_FOUND'].includes(code)) leaks.push(`${a.info.name} as teacher: ${code}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('institute-admin actions refuse a teacher of the institute and another institute’s owner', async () => {
    const leaks: string[] = [];
    for (const a of ACTIONS.filter((x) => x.info.auth === 'institute-admin')) {
      actAs(teacher.user, { workspace: instituteId });
      let code = codeOf(await call(a, { orgId: instituteId }));
      if (!['FORBIDDEN', 'NOT_FOUND'].includes(code)) leaks.push(`${a.info.name} as teacher: ${code}`);
      actAs(owner.user, { workspace: instituteId });
      code = codeOf(await call(a, { orgId: otherInstituteId }));
      if (!['FORBIDDEN', 'NOT_FOUND'].includes(code)) leaks.push(`${a.info.name} cross-tenant: ${code}`);
    }
    expect(leaks).toEqual([]);
  });

  it('a teacher cannot act in a workspace they do not belong to', async () => {
    const leaks: string[] = [];
    for (const a of ACTIONS.filter((x) => x.info.auth === 'teacher')) {
      // The active-workspace cookie points at someone else's institute: the context must refuse it, not trust it.
      actAs(teacher.user, { workspace: otherInstituteId });
      const r = await call(a, probeInput());
      if (r.ok) leaks.push(`${a.info.name}: OK`);
    }
    expect(leaks).toEqual([]);
  });
});

describe('feature matrix: off at each level → every gated entry point refuses', () => {
  const gatedActions = () => ACTIONS.filter((a) => a.info.feature && a.info.auth !== 'public');

  it('with everything on, no gated action reports FEATURE_DISABLED (the probe reaches the handler)', async () => {
    const wrong: string[] = [];
    for (const a of gatedActions()) {
      actFor(a.info.auth);
      const code = codeOf(await call(a, probeInput()));
      if (code === 'FEATURE_DISABLED' || code === 'UNAUTHENTICATED') wrong.push(`${a.info.name}: ${code}`);
    }
    expect(wrong).toEqual([]);
  });

  for (const key of FEATURE_KEYS) {
    describe(key, () => {
      const affected = withDependants(key);

      for (const level of LEVELS) {
        it(`off at the ${level} level`, async () => {
          await switchOff(key, level);
          const leaks: string[] = [];

          // Actions: teacher and student actions honour every level; other kinds only see the platform switch.
          for (const a of gatedActions()) {
            const f = a.info.feature as FeatureKey;
            if (!affected.has(f)) continue;
            const perTenant = a.info.auth === 'teacher' || a.info.auth === 'student';
            if (!perTenant && level !== 'platform') continue;
            if (a.info.auth === 'student' && !FEATURE_CATALOG[f].studentFacing && level !== 'platform')
              continue;
            actFor(a.info.auth);
            const code = codeOf(await call(a, probeInput()));
            if (code !== 'FEATURE_DISABLED') leaks.push(`action ${a.info.name}: ${code}`);
          }

          // Route handlers.
          for (const r of ROUTES) {
            const f = r.info.feature;
            if (!f || !affected.has(f)) continue;
            // Signed webhooks have no caller: only their own platform switch applies there, and the queued job
            // re-checks the owning teacher (covered by the jobs part below).
            if (r.info.auth === 'none' && (level !== 'platform' || f !== key)) continue;
            actFor(r.info.auth === 'user' ? 'teacher' : r.info.auth);
            const res = (await r.fn(routeRequest(r.method, f), {
              params: Promise.resolve(routeParams),
            })) as Response;
            const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
            const blocked = res.status === 403 && body?.error?.code === 'FEATURE_DISABLED';
            // `user` routes (bell, messages poll) are shared by teachers and students; below the platform level they
            // answer with an empty payload for a teacher whose feature is off instead of an error.
            const emptyForTeacher =
              r.info.auth === 'user' && level !== 'platform' && res.ok && isEmptyPayload(body);
            if (!blocked && !emptyForTeacher)
              leaks.push(`route ${r.info.name}: ${res.status} ${body?.error?.code ?? ''}`);
          }

          // Effective set → shell nav, UI contributions and assistant tools.
          const resolution = await resolveEffectiveFeatures({ userId: teacher.userId, orgId: instituteId });
          for (const k of affected) expect(resolution.effective.has(k), `${k} effective`).toBe(false);
          const effective = resolution.effective;
          const students = studentSide(effective).features;
          const own = (m: { module: string }) => affected.has(m.module as FeatureKey);
          const navIds = new Set(
            [...affected]
              .flatMap((k) => [
                ...(featureManifests[k].nav?.teacher ?? []),
                ...(featureManifests[k].nav?.student ?? []),
              ])
              .map((n) => n.id),
          );
          for (const item of [...getNav('teacher', effective), ...getNav('student', students)]) {
            if (navIds.has(item.id)) leaks.push(`nav ${item.id}`);
          }
          for (const kind of [
            'classTabs',
            'dashboardWidgets',
            'studentHomeWidgets',
            'settingsSections',
            'classesHeaderActions',
            'calendarEvents',
          ] as const) {
            for (const c of getContributions(effective, kind)) if (own(c)) leaks.push(`${kind} ${c.module}`);
            for (const c of getContributions(students, kind))
              if (own(c)) leaks.push(`student ${kind} ${c.module}`);
          }
          for (const tool of [...assistantToolsFor(effective), ...(await loadAssistantToolsFor(effective))]) {
            if (affected.has(tool.feature)) leaks.push(`assistant tool ${tool.name}`);
          }

          // Jobs queued for this teacher complete as `skipped` without running. `alwaysRun` jobs (recording bot
          // sync/sweep and webhooks) are the exception by design: they must run when the feature is off so they can
          // REMOVE scheduled bots, and they re-check the feature before creating anything (see
          // src/features/recording/bot-cleanup.integration.test.ts).
          const featureJobs = [...jobRegistry.values()].filter(
            (j) => j.feature && affected.has(j.feature) && !j.alwaysRun,
          );
          for (const job of featureJobs) {
            const [row] = await getDb()
              .insert(jobs)
              .values({
                name: job.name,
                payload: {},
                runAt: new Date(Date.now() - 1000),
                maxAttempts: 1,
                feature: job.feature,
                orgId: instituteId,
                teacherId: teacher.userId,
              })
              .returning({ id: jobs.id });
            await drainJobs(jobRegistry, { max: 5 });
            const [after] = await getDb()
              .select({ status: jobs.status })
              .from(jobs)
              .where(eq(jobs.id, row!.id));
            if (after?.status !== 'skipped') leaks.push(`job ${job.name}: ${after?.status}`);
          }

          // Notifications from the feature are suppressed (teacher and student audiences).
          for (const audience of ['teacher', 'student'] as const) {
            const r = await notify({
              userIds: [audience === 'teacher' ? teacher.userId : student.userId],
              orgId: instituteId,
              teacherId: teacher.userId,
              feature: key,
              audience,
              type: `${key}.matrix_probe`,
              title: 'Probe',
            });
            if (!r.suppressed) leaks.push(`notification to ${audience}`);
          }

          expect(leaks).toEqual([]);
        });
      }

      it('back on: the gates open again', async () => {
        await switchOff(key, 'teacher');
        await setTeacherFeatures(teacher.userId, FEATURE_KEYS);
        const resolution = await resolveEffectiveFeatures({ userId: teacher.userId, orgId: instituteId });
        expect(resolution.effective.has(key)).toBe(true);
        for (const a of gatedActions().filter((x) => x.info.feature === key)) {
          actFor(a.info.auth);
          expect(codeOf(await call(a, probeInput())), a.info.name).not.toBe('FEATURE_DISABLED');
        }
      });
    });
  }

  it('the policy switch is per institute: the same teacher keeps the feature in their personal workspace', async () => {
    await switchOff('quizzes', 'institute');
    const inInstitute = await resolveEffectiveFeatures({ userId: teacher.userId, orgId: instituteId });
    const personal = await resolveEffectiveFeatures({ userId: teacher.userId, orgId: teacher.orgId });
    expect(inInstitute.effective.has('quizzes')).toBe(false);
    expect(personal.effective.has('quizzes')).toBe(true);
    const rows = await getDb()
      .select()
      .from(orgFeaturePolicies)
      .where(and(eq(orgFeaturePolicies.orgId, instituteId), eq(orgFeaturePolicies.featureKey, 'quizzes')));
    expect(rows).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------ helpers

const routeParams = { id: 'fil_doesnotexist', key: 'missing', all: ['session'] };

function routeRequest(method: string, feature?: string): Request {
  const url = new URL('http://localhost/api/probe');
  url.searchParams.set('orgId', instituteId);
  url.searchParams.set('as', 'teacher');
  const init: RequestInit = { method };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = JSON.stringify(feature === 'assistant' ? { message: 'hi' } : {});
    init.headers = { 'content-type': 'application/json' };
  }
  return new Request(url, init);
}

function isEmptyPayload(body: unknown): boolean {
  if (!body || typeof body !== 'object' || !('data' in body)) return false;
  const data = (body as { data: unknown }).data;
  if (data === null) return true;
  if (typeof data !== 'object') return false;
  return Object.values(data as Record<string, unknown>).every(
    (v) => v === null || v === 0 || v === false || (Array.isArray(v) && v.length === 0),
  );
}

function countMatches(dir: string, re: RegExp, skip: RegExp): number {
  let n = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !skip.test(e.name))
        n += (fs.readFileSync(p, 'utf8').match(re) ?? []).length;
    }
  };
  walk(path.join(process.cwd(), dir));
  return n;
}
