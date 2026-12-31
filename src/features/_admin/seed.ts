import { eq } from 'drizzle-orm';
import {
  aiUsage,
  auditLog,
  jobs,
  platformFeatures,
  pricingSettings,
  usageEvents,
  webhookEvents,
} from '@/db/schema';
import type { FeatureSeed, SeedTeacher } from '@/lib/seed/types';
import { USAGE_EVENTS } from './constants';
import { monthSpendByTeacher } from './server/ai';

/**
 * Admin demo data: 60 days of usage events and metered AI calls for the seeded teachers and their students (so the
 * usage dashboard, overview trends and AI budgets are meaningful), AI budget caps, a beta rollout, one failed and one
 * dead job, a failed webhook and a few audit entries. Deterministic (seeded PRNG) so screenshots are stable.
 */

const DAYS = 60;
const MICRO = 1_000_000;

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEACHER_PROFILE: Record<
  SeedTeacher['key'],
  {
    activity: number;
    recordingsPerWeek: number;
    aiCallsPerDay: number;
    tier: 'economy' | 'standard' | 'premium';
    events: string[];
  }
> = {
  priya: {
    activity: 0.85,
    recordingsPerWeek: 4,
    aiCallsPerDay: 7,
    tier: 'premium',
    events: [
      'scheduling.class_created',
      'summaries.review_completed',
      'summaries.shared',
      'content_library.item_shared',
      'quizzes.created',
      'assignments.graded',
      'messaging.message_sent',
      'student_insights.profile_viewed',
      'assistant.message_sent',
      'planner.plan_scheduled',
    ],
  },
  rahul: {
    activity: 0.7,
    recordingsPerWeek: 3,
    aiCallsPerDay: 4,
    tier: 'standard',
    events: [
      'scheduling.class_created',
      'summaries.review_completed',
      'quizzes.created',
      'ai_content.generated',
      'assignments.created',
      'messaging.message_sent',
    ],
  },
  fatima: {
    activity: 0.6,
    recordingsPerWeek: 2,
    aiCallsPerDay: 0,
    tier: 'standard',
    events: [
      'scheduling.class_created',
      'assignments.created',
      'assignments.graded',
      'messaging.message_sent',
      'dashboard.viewed',
    ],
  },
  elena: {
    activity: 0.5,
    recordingsPerWeek: 2,
    aiCallsPerDay: 3,
    tier: 'economy',
    events: [
      'scheduling.class_created',
      'summaries.review_completed',
      'content_library.item_shared',
      'quizzes.created',
      'syllabus.imported',
    ],
  },
};

const MODELS = {
  economy: {
    generate: 'anthropic/claude-haiku-5.5',
    long: 'google/gemini-3.8-flash',
    inP: 1e-6,
    outP: 5e-6,
    longIn: 0.3e-6,
    longOut: 2.5e-6,
  },
  standard: {
    generate: 'anthropic/claude-sonnet-5.5',
    long: 'anthropic/claude-sonnet-5.5',
    inP: 3e-6,
    outP: 15e-6,
    longIn: 3e-6,
    longOut: 15e-6,
  },
  premium: {
    generate: 'anthropic/claude-opus-5.5',
    long: 'anthropic/claude-opus-5.5',
    inP: 5e-6,
    outP: 25e-6,
    longIn: 5e-6,
    longOut: 25e-6,
  },
} as const;

const AI_TASKS: {
  feature: string;
  task: string;
  kind: 'generate' | 'long_context' | 'chat';
  inTok: [number, number];
  outTok: [number, number];
}[] = [
  {
    feature: 'summaries',
    task: 'summaries.class_summary',
    kind: 'long_context',
    inTok: [18_000, 42_000],
    outTok: [1_500, 3_500],
  },
  {
    feature: 'summaries',
    task: 'summaries.topic_summaries',
    kind: 'generate',
    inTok: [6_000, 14_000],
    outTok: [1_200, 3_000],
  },
  {
    feature: 'ai_content',
    task: 'ai_content.quiz',
    kind: 'generate',
    inTok: [3_000, 9_000],
    outTok: [1_000, 2_500],
  },
  {
    feature: 'ai_content',
    task: 'ai_content.flashcards',
    kind: 'generate',
    inTok: [2_000, 6_000],
    outTok: [800, 1_800],
  },
  { feature: 'assistant', task: 'assistant.chat', kind: 'chat', inTok: [1_500, 5_000], outTok: [200, 800] },
  {
    feature: 'syllabus',
    task: 'syllabus.import',
    kind: 'long_context',
    inTok: [8_000, 20_000],
    outTok: [1_500, 3_000],
  },
];

export const seed: FeatureSeed = async ({ db, world, log }) => {
  const rand = rng(20261114);
  const between = (lo: number, hi: number) => Math.round(lo + rand() * (hi - lo));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const now = world.now.getTime();
  /** A timestamp `daysAgo` days back, during Indian teaching hours (03:30–14:30 UTC = 09:00–20:00 IST). */
  const at = (daysAgo: number) => {
    const dayStart = Math.floor((now - daysAgo * 86_400_000) / 86_400_000) * 86_400_000;
    return new Date(dayStart + (3.5 + rand() * 11) * 3_600_000);
  };
  const past = (d: Date) => (d.getTime() > now ? new Date(now - between(5, 120) * 60_000) : d);

  const events: (typeof usageEvents.$inferInsert)[] = [];
  const calls: (typeof aiUsage.$inferInsert)[] = [];

  for (const teacher of world.teachers) {
    const profile = TEACHER_PROFILE[teacher.key];
    const myBatches = world.batches.filter((b) => b.teacherId === teacher.userId);
    const orgId = myBatches[0]?.orgId ?? teacher.personalOrgId;
    for (let d = DAYS - 1; d >= 0; d--) {
      const weekday = new Date(now - d * 86_400_000).getUTCDay();
      const busy = weekday !== 0 && rand() < profile.activity;
      if (!busy) continue;
      // Teacher actions.
      for (let i = between(1, 4); i > 0; i--) {
        const event = pick(profile.events);
        events.push({
          event,
          feature: event.split('.')[0] ?? null,
          userId: teacher.userId,
          role: 'teacher',
          orgId,
          teacherId: teacher.userId,
          quantity: 1,
          createdAt: past(at(d)),
        });
      }
      // Recorded classes (with attendance by students who have accounts).
      if (rand() < profile.recordingsPerWeek / 6 && myBatches.length) {
        const batch = pick(myBatches);
        const minutes = between(45, 95);
        const when = past(at(d));
        events.push({
          event: USAGE_EVENTS.classRecorded,
          feature: 'recording',
          userId: teacher.userId,
          role: 'teacher',
          orgId: batch.orgId,
          teacherId: teacher.userId,
          quantity: minutes,
          props: { batchId: batch.batchId },
          createdAt: when,
        });
        for (const key of batch.studentKeys) {
          const student = world.students.find((s) => s.key === key);
          if (!student?.userId || rand() < 0.15) continue;
          events.push({
            event: USAGE_EVENTS.attended,
            feature: 'attendance',
            userId: student.userId,
            role: 'student',
            orgId: batch.orgId,
            teacherId: teacher.userId,
            quantity: Math.max(10, minutes - between(0, 20)),
            props: { batchId: batch.batchId },
            createdAt: new Date(when.getTime() + 60_000),
          });
        }
      }
      // AI calls attributed to the teacher.
      const tier = MODELS[profile.tier];
      for (let i = profile.aiCallsPerDay ? between(1, profile.aiCallsPerDay) : 0; i > 0; i--) {
        const task = pick(AI_TASKS);
        const long = task.kind === 'long_context';
        const prompt = between(...task.inTok);
        const completion = between(...task.outTok);
        const cost = long
          ? prompt * tier.longIn + completion * tier.longOut
          : prompt * tier.inP + completion * tier.outP;
        const failed = rand() < 0.02;
        calls.push({
          userId: teacher.userId,
          orgId,
          teacherId: teacher.userId,
          feature: task.feature,
          task: task.task,
          taskKind: task.kind,
          tier: profile.tier,
          model: long ? tier.long : tier.generate,
          provider: 'openrouter',
          promptTokens: failed ? 0 : prompt,
          completionTokens: failed ? 0 : completion,
          totalTokens: failed ? 0 : prompt + completion,
          costMicroUsd: failed ? 0 : Math.round(cost * MICRO),
          latencyMs: between(1_200, 28_000),
          status: failed ? 'error' : 'ok',
          errorCode: failed ? 'EXTERNAL_SERVICE' : null,
          createdAt: past(at(d)),
        });
      }
    }
  }

  // Student activity (students with accounts), attributed to the teacher of each batch.
  const studentEvents = [
    { event: USAGE_EVENTS.quizSubmitted, feature: 'quizzes', p: 0.25 },
    { event: USAGE_EVENTS.assignmentSubmitted, feature: 'assignments', p: 0.15 },
    { event: USAGE_EVENTS.questionAsked, feature: 'class_qa', p: 0.12 },
    { event: 'content_library.item_viewed', feature: 'content_library', p: 0.35 },
    { event: 'summaries.summary_viewed', feature: 'summaries', p: 0.3 },
    { event: 'messaging.message_sent', feature: 'messaging', p: 0.1 },
  ];
  for (const batch of world.batches) {
    for (const key of batch.studentKeys) {
      const student = world.students.find((s) => s.key === key);
      if (!student?.userId) continue;
      const diligence = 0.5 + rand() * 0.5;
      for (let d = DAYS - 1; d >= 0; d--) {
        if (rand() > diligence * 0.6) continue;
        for (const e of studentEvents) {
          if (rand() > e.p) continue;
          events.push({
            event: e.event,
            feature: e.feature,
            userId: student.userId,
            role: 'student',
            orgId: batch.orgId,
            teacherId: batch.teacherId,
            quantity: 1,
            createdAt: past(at(d)),
          });
        }
      }
    }
  }

  for (let i = 0; i < events.length; i += 500) await db.insert(usageEvents).values(events.slice(i, i + 500));
  for (let i = 0; i < calls.length; i += 500) await db.insert(aiUsage).values(calls.slice(i, i + 500));
  log(`${events.length} usage events and ${calls.length} AI calls over ${DAYS} days`);

  // AI budgets: $25/month by default, warn at 80%; Priya (premium) gets $150; Elena (economy) $0.25 so she shows "close to cap",
  // or more late in a long month: a fixed amount ran out on the 31st and stopped her AI.
  const priya = world.teachers.find((t) => t.key === 'priya');
  const elena = world.teachers.find((t) => t.key === 'elena');
  const overrides: Record<string, number> = {};
  if (priya) overrides[priya.userId] = 150 * MICRO;
  if (elena) {
    const spent = (await monthSpendByTeacher([elena.userId], db)).get(elena.userId) ?? 0;
    overrides[elena.userId] = Math.max(0.25 * MICRO, Math.ceil(spent / 0.85));
  }
  await db
    .update(pricingSettings)
    .set({ aiBudgetMicroUsd: 25 * MICRO, aiBudgetWarnPct: 80, aiBudgetOverrides: overrides })
    .where(eq(pricingSettings.id, 'default'));

  // A beta rollout: the AI assistant is in beta for BrightPath Academy and Elena.
  await db
    .update(platformFeatures)
    .set({
      status: 'beta',
      betaOrgIds: [world.institute.orgId],
      betaUserIds: elena ? [elena.userId] : [],
      note: 'Beta with BrightPath first; open to everyone after the December review.',
      updatedById: world.admin.userId,
    })
    .where(eq(platformFeatures.key, 'assistant'));

  // Operations demo: one job waiting to retry, one that gave up, one failed webhook.
  const hourAgo = new Date(now - 3_600_000);
  await db.insert(jobs).values([
    {
      name: 'notifications.send_email',
      payload: { demo: true },
      status: 'failed',
      attempts: 2,
      maxAttempts: 5,
      runAt: new Date(now + 6 * 3_600_000),
      lastError: 'Email provider returned 503 Service Unavailable',
      feature: 'notifications',
      orgId: world.institute.orgId,
      updatedAt: hourAgo,
    },
    {
      name: 'platform.send_email',
      payload: { demo: true },
      status: 'dead',
      attempts: 5,
      maxAttempts: 5,
      runAt: hourAgo,
      lastError: 'Invalid recipient address: "rohan.gupta@student" (no domain)',
      orgId: world.institute.orgId,
      finishedAt: hourAgo,
      updatedAt: hourAgo,
    },
  ]);
  await db.insert(webhookEvents).values({
    provider: 'recall',
    externalId: 'msg_demo_failed_1',
    eventType: 'transcript.failed',
    payload: { demo: true },
    status: 'failed',
    orgId: world.institute.orgId,
    error: 'Transcript provider timed out for bot bot_demo_7',
    receivedAt: new Date(now - 26 * 3_600_000),
  });

  // A short history in the audit log.
  await db.insert(auditLog).values([
    {
      actorId: world.admin.userId,
      action: 'feature.status_changed',
      targetType: 'feature',
      targetId: 'assistant',
      diff: { status: { from: 'off', to: 'beta' } },
      createdAt: new Date(now - 9 * 86_400_000),
    },
    {
      actorId: world.admin.userId,
      action: 'ai.budget_updated',
      targetType: 'pricing',
      targetId: 'default',
      diff: { aiBudgetMicroUsd: { from: 0, to: 25 * MICRO } },
      createdAt: new Date(now - 5 * 86_400_000),
    },
  ]);
};
