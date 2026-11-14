import 'server-only';
import { and, asc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { aiTiers, aiUsage, pricingSettings, users } from '@/db/schema';
import { ai, aiCallerForPlatform, DEFAULT_AI_TIERS, invalidateAiTierCache } from '@/lib/ai';
import { audit, diffOf } from '@/lib/audit';
import type { AdminContext } from '@/lib/context';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { conflict, isAppError, limitReached, notFound } from '@/lib/errors';
import { MICRO_USD, type AdminAiTaskKind } from '../constants';
import { startOfMonth } from '../range';

// ---------------------------------------------------------------- tiers

export interface AdminTierRow {
  key: string;
  label: string;
  description: string;
  rank: number;
  models: Record<AdminAiTaskKind, string>;
  active: boolean;
  /** One of the built-in tiers (economy / standard / premium). */
  builtIn: boolean;
  /** The admin has saved changes over the built-in defaults. */
  customised: boolean;
}

export async function listTierRows(db: Db = getDb()): Promise<AdminTierRow[]> {
  const rows = await db.select().from(aiTiers).orderBy(asc(aiTiers.rank));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: AdminTierRow[] = DEFAULT_AI_TIERS.map((t) => {
    const r = byKey.get(t.key);
    const models = r
      ? { chat: r.chatModel, generate: r.generateModel, long_context: r.longContextModel }
      : { ...t.models };
    return {
      key: t.key,
      label: r?.label ?? t.label,
      description: r?.description ?? t.description,
      rank: r?.rank ?? t.rank,
      models,
      active: r?.active ?? true,
      builtIn: true,
      customised: Boolean(r) && JSON.stringify(models) !== JSON.stringify(t.models),
    };
  });
  for (const r of rows) {
    if (DEFAULT_AI_TIERS.some((t) => t.key === r.key)) continue;
    out.push({
      key: r.key,
      label: r.label,
      description: r.description ?? '',
      rank: r.rank,
      models: { chat: r.chatModel, generate: r.generateModel, long_context: r.longContextModel },
      active: r.active,
      builtIn: false,
      customised: true,
    });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

export async function updateTier(
  ctx: AdminContext,
  input: { key: string; label: string; description: string; models: Record<AdminAiTaskKind, string> },
): Promise<AdminTierRow> {
  const result = await withTransaction(async (tx) => {
    const tiers = await listTierRows(tx);
    const before = tiers.find((t) => t.key === input.key);
    if (!before) throw notFound('AI tier');
    const values = {
      label: input.label,
      description: input.description,
      chatModel: input.models.chat,
      generateModel: input.models.generate,
      longContextModel: input.models.long_context,
    };
    await tx
      .insert(aiTiers)
      .values({
        key: input.key,
        rank: before.rank,
        active: before.active,
        updatedById: ctx.userId,
        ...values,
      })
      .onConflictDoUpdate({
        target: aiTiers.key,
        set: { ...values, updatedById: ctx.userId, updatedAt: new Date() },
      });
    await audit(
      { userId: ctx.userId },
      'ai.tier_updated',
      { type: 'ai_tier', id: input.key },
      diffOf(
        { label: before.label, description: before.description, ...flatModels(before.models) },
        { label: input.label, description: input.description, ...flatModels(input.models) },
      ),
      { db: tx },
    );
    return {
      ...before,
      label: input.label,
      description: input.description,
      models: input.models,
      customised: true,
    };
  });
  invalidateAiTierCache();
  return result;
}

function flatModels(m: Record<AdminAiTaskKind, string>) {
  return { chatModel: m.chat, generateModel: m.generate, longContextModel: m.long_context };
}

/** Restricts which tiers teachers can pick. At least one tier must stay available. */
export async function setTierActive(
  ctx: AdminContext,
  input: { key: string; active: boolean },
): Promise<void> {
  await withTransaction(async (tx) => {
    const tiers = await listTierRows(tx);
    const tier = tiers.find((t) => t.key === input.key);
    if (!tier) throw notFound('AI tier');
    if (tier.active === input.active) return;
    if (!input.active && tiers.filter((t) => t.active).length <= 1) {
      throw conflict('At least one AI tier must stay available to teachers.');
    }
    await tx
      .insert(aiTiers)
      .values({
        key: tier.key,
        label: tier.label,
        description: tier.description,
        rank: tier.rank,
        ...flatModels(tier.models),
        active: input.active,
        updatedById: ctx.userId,
      })
      .onConflictDoUpdate({
        target: aiTiers.key,
        set: { active: input.active, updatedById: ctx.userId, updatedAt: new Date() },
      });
    await audit(
      { userId: ctx.userId },
      input.active ? 'ai.tier_enabled' : 'ai.tier_disabled',
      { type: 'ai_tier', id: tier.key },
      { active: { from: tier.active, to: input.active } },
      { db: tx },
    );
  });
  invalidateAiTierCache();
}

/** Sends a sample prompt to a model through the platform AI module (metered as feature "platform"). */
export async function testModel(input: {
  model: string;
  prompt: string;
}): Promise<{ text: string; model: string; totalTokens: number; costMicroUsd: number; latencyMs: number }> {
  const started = performance.now();
  const caller = await aiCallerForPlatform();
  const res = await ai.generate({
    feature: 'platform',
    task: 'admin.model_test',
    caller,
    kind: 'chat',
    model: input.model,
    prompt: input.prompt,
    maxTokens: 400,
    temperature: 0.2,
  });
  return {
    text: res.text,
    model: res.model,
    totalTokens: res.usage.totalTokens,
    costMicroUsd: res.usage.costUsd ? Math.round(res.usage.costUsd * MICRO_USD) : 0,
    latencyMs: Math.round(performance.now() - started),
  };
}

// ---------------------------------------------------------------- budgets

export interface AiBudgetSettings {
  /** Default monthly cap per teacher (micro-USD, 0 = no cap). */
  defaultMicroUsd: number;
  warnPct: number;
  overrides: Record<string, number>;
}

export async function loadAiBudgetSettings(db: Db = getDb()): Promise<AiBudgetSettings> {
  const [row] = await db
    .select({
      cap: pricingSettings.aiBudgetMicroUsd,
      warn: pricingSettings.aiBudgetWarnPct,
      overrides: pricingSettings.aiBudgetOverrides,
    })
    .from(pricingSettings)
    .where(eq(pricingSettings.id, 'default'))
    .limit(1);
  return { defaultMicroUsd: row?.cap ?? 0, warnPct: row?.warn ?? 80, overrides: row?.overrides ?? {} };
}

export function capFor(settings: AiBudgetSettings, teacherId: string): number {
  return settings.overrides[teacherId] ?? settings.defaultMicroUsd;
}

export type BudgetState = 'no_cap' | 'ok' | 'warning' | 'over';

export function budgetState(spent: number, cap: number, warnPct: number): BudgetState {
  if (cap <= 0) return 'no_cap';
  if (spent >= cap) return 'over';
  if (spent >= (cap * warnPct) / 100) return 'warning';
  return 'ok';
}

export async function updateAiBudget(
  ctx: AdminContext,
  input: { defaultUsd: number; warnPct: number },
): Promise<void> {
  const cap = Math.round(input.defaultUsd * MICRO_USD);
  await withTransaction(async (tx) => {
    const before = await loadAiBudgetSettings(tx);
    await tx
      .insert(pricingSettings)
      .values({
        id: 'default',
        aiBudgetMicroUsd: cap,
        aiBudgetWarnPct: input.warnPct,
        updatedById: ctx.userId,
      })
      .onConflictDoUpdate({
        target: pricingSettings.id,
        set: {
          aiBudgetMicroUsd: cap,
          aiBudgetWarnPct: input.warnPct,
          updatedById: ctx.userId,
          updatedAt: new Date(),
        },
      });
    await audit(
      { userId: ctx.userId },
      'ai.budget_updated',
      { type: 'pricing', id: 'default' },
      diffOf(
        { aiBudgetMicroUsd: before.defaultMicroUsd, aiBudgetWarnPct: before.warnPct },
        { aiBudgetMicroUsd: cap, aiBudgetWarnPct: input.warnPct },
      ),
      { db: tx },
    );
  });
}

export async function setTeacherBudget(
  ctx: AdminContext,
  input: { userId: string; usd: number | null },
): Promise<void> {
  const [user] = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!user) throw notFound('Teacher');
  await withTransaction(async (tx) => {
    const before = await loadAiBudgetSettings(tx);
    const overrides = { ...before.overrides };
    if (input.usd === null) delete overrides[input.userId];
    else overrides[input.userId] = Math.round(input.usd * MICRO_USD);
    await tx
      .insert(pricingSettings)
      .values({ id: 'default', aiBudgetOverrides: overrides, updatedById: ctx.userId })
      .onConflictDoUpdate({
        target: pricingSettings.id,
        set: { aiBudgetOverrides: overrides, updatedById: ctx.userId, updatedAt: new Date() },
      });
    await audit(
      { userId: ctx.userId },
      'ai.teacher_budget_updated',
      { type: 'user', id: input.userId },
      {
        budgetMicroUsd: { from: before.overrides[input.userId] ?? null, to: overrides[input.userId] ?? null },
      },
      { db: tx },
    );
  });
}

/** AI spend this calendar month per teacher (micro-USD). */
export async function monthSpendByTeacher(
  teacherIds: string[] | null,
  db: Db = getDb(),
  now: Date = new Date(),
): Promise<Map<string, number>> {
  const rows = await db
    .select({
      teacherId: aiUsage.teacherId,
      cost: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)`,
    })
    .from(aiUsage)
    .where(
      and(
        gte(aiUsage.createdAt, startOfMonth(now)),
        isNotNull(aiUsage.teacherId),
        teacherIds ? inArray(aiUsage.teacherId, teacherIds.length ? teacherIds : ['-']) : undefined,
      ),
    )
    .groupBy(aiUsage.teacherId);
  return new Map(rows.flatMap((r) => (r.teacherId ? [[r.teacherId, Number(r.cost)] as const] : [])));
}

export interface TeacherBudgetRow {
  userId: string;
  name: string;
  email: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  overridden: boolean;
  state: BudgetState;
}

/** Teachers who spent anything this month or have an override, with their budget state (highest share first). */
export async function teacherBudgets(db: Db = getDb()): Promise<TeacherBudgetRow[]> {
  const settings = await loadAiBudgetSettings(db);
  const spend = await monthSpendByTeacher(null, db);
  const ids = [...new Set([...spend.keys(), ...Object.keys(settings.overrides)])];
  if (!ids.length) return [];
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(inArray(users.id, ids));
  return people
    .map((p) => {
      const spent = spend.get(p.id) ?? 0;
      const cap = capFor(settings, p.id);
      return {
        userId: p.id,
        name: p.name,
        email: p.email,
        spentMicroUsd: spent,
        capMicroUsd: cap,
        overridden: p.id in settings.overrides,
        state: budgetState(spent, cap, settings.warnPct),
      };
    })
    .sort((a, b) => share(b) - share(a) || b.spentMicroUsd - a.spentMicroUsd);
}

function share(r: { spentMicroUsd: number; capMicroUsd: number }) {
  return r.capMicroUsd > 0 ? r.spentMicroUsd / r.capMicroUsd : 0;
}

/** Budget check for one teacher: state, spend and cap this month. */
export async function checkAiBudget(
  teacherId: string,
  db: Db = getDb(),
): Promise<{ state: BudgetState; spentMicroUsd: number; capMicroUsd: number }> {
  const settings = await loadAiBudgetSettings(db);
  const cap = capFor(settings, teacherId);
  if (cap <= 0) return { state: 'no_cap', spentMicroUsd: 0, capMicroUsd: 0 };
  const spent = (await monthSpendByTeacher([teacherId], db)).get(teacherId) ?? 0;
  return { state: budgetState(spent, cap, settings.warnPct), spentMicroUsd: spent, capMicroUsd: cap };
}

/**
 * Hard stop: throws LIMIT_REACHED when the teacher has used their monthly AI budget. Intended to run before every
 * AI call (see "Platform requests" in docs/features/_admin.md — the gateway needs a pre-call hook to call this).
 */
export async function assertWithinAiBudget(teacherId: string, db: Db = getDb()): Promise<void> {
  try {
    const { state } = await checkAiBudget(teacherId, db);
    if (state === 'over') {
      throw limitReached(
        'You’ve used this month’s AI budget. AI features resume next month, or ask the platform admin to raise it.',
      );
    }
  } catch (error) {
    if (isAppError(error)) throw error;
    // Budget lookups must never take AI down: fail open.
    return;
  }
}
