import 'server-only';
import { and, eq, ne } from 'drizzle-orm';
import { aiConnections } from '@/db/schema';
import { CLOUD_AI_OFFERED, cloudModelName, cloudProvider, isCloudProvider, type CloudProviderKey } from '@/lib/ai/cloud';
import { activeConnection, createCloudProvider, KEY_PURPOSE, localModelOf } from '@/lib/ai/connections';
import { APP_AWAY_MS, dropLocalWork } from '@/lib/ai/local';
import { audit } from '@/lib/audit';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { getDb, withTransaction, type Db } from '@/lib/db';
import { isAppError, notFound, validation } from '@/lib/errors';
import { isAiOfferedByPlatform, loadTeacherSelection } from '@/lib/features/engine';
import { AI_FEATURES, withDependencies } from '@/lib/features/catalog';
import { setTeacherFeatures } from '@/lib/tenancy';
import { track } from '@/lib/usage';

/** What Settings → AI shows. Never the key itself. */
export interface AiConnectionView {
  provider: string;
  active: boolean;
  model: string;
  modelName: string;
  keyHint: string | null;
  runtime: 'builtin' | 'ollama' | null;
  problem: string | null;
  /** `local`: the desktop app has asked for work in the last minute or so. */
  appOpen: boolean;
}

function mustBeOffered(provider: string): void {
  if (provider !== 'local' && !CLOUD_AI_OFFERED) throw notFound('AI connection');
}

export async function listAiConnections(userId: string): Promise<AiConnectionView[]> {
  const rows = await getDb().select().from(aiConnections).where(eq(aiConnections.userId, userId));
  return rows.filter((r) => CLOUD_AI_OFFERED || r.provider === 'local').map((r) => ({
    provider: r.provider,
    active: r.active,
    model: r.model,
    modelName: isCloudProvider(r.provider) ? cloudModelName(r.provider, r.model) : localModelOf(r).label,
    keyHint: r.secretHint,
    runtime: r.runtime,
    problem: r.problem,
    appOpen: !!r.lastSeenAt && Date.now() - r.lastSeenAt.getTime() < APP_AWAY_MS,
  }));
}

/** Asks the company one tiny question: it proves the key, the credit and the model in one go. */
async function tryKey(key: CloudProviderKey, apiKey: string, model: string): Promise<void> {
  try {
    await createCloudProvider(key, apiKey).chat({
      task: 'platform.key_check',
      model,
      messages: [{ role: 'user', content: 'Reply with the word OK.' }],
      maxTokens: 200,
      signal: AbortSignal.timeout(40_000),
    });
  } catch (error) {
    const message = isAppError(error) ? error.message : 'We couldn’t check this key. Try again.';
    throw validation({ apiKey: [message.replace(' Check it in Settings → AI.', ' Copy it again and paste the whole key.')] }, message);
  }
}

/** Makes `provider` the one that runs everything, and switches the AI features on the first time. */
async function activate(tx: Db, userId: string, provider: string): Promise<void> {
  await tx
    .update(aiConnections)
    .set({ active: false })
    .where(and(eq(aiConnections.userId, userId), ne(aiConnections.provider, provider)));
  await tx
    .update(aiConnections)
    .set({ active: true, activatedAt: new Date(), problem: null })
    .where(and(eq(aiConnections.userId, userId), eq(aiConnections.provider, provider)));
}

async function afterActivate(userId: string, provider: string): Promise<void> {
  // Everything AI starts working. Whoever chose some of it before keeps that choice.
  const selection = await loadTeacherSelection(userId);
  const chosen = selection.some((k) => AI_FEATURES.includes(k)) ? selection : [...selection, ...AI_FEATURES];
  const wanted = withDependencies([...chosen]);
  if (wanted.length !== selection.length) await setTeacherFeatures(userId, wanted);
  // Questions meant for the computer are asked again of whatever is in use now.
  if (provider !== 'local') await dropLocalWork(userId);
  await audit({ userId }, 'teacher.ai_connected', { type: 'user', id: userId }, { provider });
  await track(
    { kind: 'explicit', userId, role: 'teacher', orgId: null, teacherId: userId },
    '_platform.ai_connected',
    { provider },
  );
}

export async function connectCloudAi(
  userId: string,
  input: { provider: CloudProviderKey; model: string; apiKey?: string | null },
): Promise<void> {
  mustBeOffered(input.provider);
  const db = getDb();
  const [before] = await db
    .select()
    .from(aiConnections)
    .where(and(eq(aiConnections.userId, userId), eq(aiConnections.provider, input.provider)))
    .limit(1);
  const saved = before?.secretEnc ? decryptSecret(before.secretEnc, KEY_PURPOSE) : null;
  const apiKey = input.apiKey?.trim() || saved;
  if (!apiKey) throw validation({ apiKey: [`Paste your ${cloudProvider(input.provider).name} key`] });
  await tryKey(input.provider, apiKey, input.model);
  const values = {
    model: input.model,
    secretEnc: encryptSecret(apiKey, KEY_PURPOSE),
    secretHint: apiKey.slice(-4),
  };
  await withTransaction(async (tx) => {
    await tx
      .insert(aiConnections)
      .values({ userId, provider: input.provider, ...values })
      .onConflictDoUpdate({ target: [aiConnections.userId, aiConnections.provider], set: values });
    await activate(tx, userId, input.provider);
  });
  await afterActivate(userId, input.provider);
}

export interface LocalAiInput {
  runtime: 'builtin' | 'ollama';
  model: string;
  label: string;
  contextTokens: number;
  /** Seconds since the teacher chose it in the app. */
  chosenAgoSec?: number;
}

/** Called by the desktop app when the teacher starts using a model there. `false`: something else is used now. */
export async function connectLocalAi(userId: string, { chosenAgoSec = 0, ...input }: LocalAiInput): Promise<boolean> {
  const active = await activeConnection(userId);
  // The download took a while and they have set up a cloud AI since: that one stays.
  const chosenAt = Date.now() - chosenAgoSec * 1000;
  if (active && active.provider !== 'local' && (active.activatedAt?.getTime() ?? 0) > chosenAt) return false;
  if (active && active.provider === 'local' && active.model !== input.model) await dropLocalWork(userId);
  const values = { ...input, lastSeenAt: new Date() };
  await withTransaction(async (tx) => {
    await tx
      .insert(aiConnections)
      .values({ userId, provider: 'local', ...values })
      .onConflictDoUpdate({ target: [aiConnections.userId, aiConnections.provider], set: values });
    await activate(tx, userId, 'local');
  });
  await afterActivate(userId, 'local');
  return true;
}

/** Switches to a connection that was set up before. */
export async function useAiConnection(userId: string, provider: string): Promise<void> {
  mustBeOffered(provider);
  const [row] = await getDb()
    .select({ provider: aiConnections.provider })
    .from(aiConnections)
    .where(and(eq(aiConnections.userId, userId), eq(aiConnections.provider, provider)))
    .limit(1);
  if (!row) throw notFound('AI connection');
  await withTransaction((tx) => activate(tx, userId, provider));
  await afterActivate(userId, provider);
}

/** Forgets the key (or the computer). Without another AI in use, the AI features switch off by themselves. */
export async function removeAiConnection(userId: string, provider: string): Promise<void> {
  const gone = await getDb()
    .delete(aiConnections)
    .where(and(eq(aiConnections.userId, userId), eq(aiConnections.provider, provider)))
    .returning({ provider: aiConnections.provider });
  if (!gone.length) return;
  if (provider === 'local') await dropLocalWork(userId);
  await audit({ userId }, 'teacher.ai_disconnected', { type: 'user', id: userId }, { provider });
}

/** Turns the AI off without forgetting anything. */
export async function pauseOwnAi(userId: string): Promise<void> {
  await getDb().update(aiConnections).set({ active: false }).where(eq(aiConnections.userId, userId));
  await dropLocalWork(userId);
}

/** The platform pays for AI itself (then connecting your own is a choice, not a must). */
export async function platformAiFor(userId: string, orgId: string | null): Promise<boolean> {
  return isAiOfferedByPlatform(userId, orgId);
}
