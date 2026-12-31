import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { aiConnections } from '@/db/schema';
import { decryptSecret } from '@/lib/crypto';
import { getDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { external } from '@/lib/errors';
import { createAnthropicProvider } from './anthropic';
import { CLOUD_AI_OFFERED, cloudProvider, isCloudProvider, type CloudProviderKey } from './cloud';
import { createLocalProvider, localInputChars, type LocalModel } from './local';
import { createOpenRouterProvider } from './openrouter';
import type { AiProvider } from './types';

/** The AI a teacher connected themselves. It goes before the platform's, costs us nothing and has no budget. */
export interface OwnAi {
  provider: AiProvider;
  model: string;
}

export const KEY_PURPOSE = 'ai-connection';

export type ConnectionRow = typeof aiConnections.$inferSelect;

export async function activeConnection(userId: string): Promise<ConnectionRow | null> {
  const [row] = await getDb()
    .select()
    .from(aiConnections)
    .where(
      and(
        eq(aiConnections.userId, userId),
        eq(aiConnections.active, true),
        CLOUD_AI_OFFERED ? undefined : eq(aiConnections.provider, 'local'),
      ),
    )
    .limit(1);
  return row ?? null;
}

export function localModelOf(row: ConnectionRow): LocalModel {
  return {
    userId: row.userId,
    runtime: row.runtime ?? 'builtin',
    model: row.model,
    label: row.label ?? row.model,
    contextTokens: row.contextTokens ?? 8192,
    lastSeenAt: row.lastSeenAt,
  };
}

let testFetch: typeof fetch | undefined;
/** Test helper: answers instead of the companies. */
export function setCloudFetchForTests(f: typeof fetch | undefined): void {
  testFetch = f;
}

export function createCloudProvider(key: CloudProviderKey, apiKey: string): AiProvider {
  const { baseUrl, name, dialect } = cloudProvider(key);
  const env = getEnv();
  const common = {
    apiKey,
    baseUrl,
    timeoutMs: env.ai.timeoutMs,
    maxRetries: env.ai.maxRetries,
    own: { key, name, dialect },
    ...(testFetch ? { fetch: testFetch, sleep: async () => undefined } : {}),
  };
  return dialect.api === 'anthropic'
    ? createAnthropicProvider(common)
    : createOpenRouterProvider({ ...common, appUrl: env.appUrl });
}

export async function ownAiFor(userId: string | null | undefined): Promise<OwnAi | null> {
  const row = userId ? await activeConnection(userId) : null;
  if (!row) return null;
  if (row.provider === 'local') return { provider: createLocalProvider(localModelOf(row)), model: row.model };
  if (!isCloudProvider(row.provider)) return null;
  const secret = row.secretEnc ? decryptSecret(row.secretEnc, KEY_PURPOSE) : null;
  if (!secret)
    throw external(row.provider, undefined, {
      message: `Enter your ${cloudProvider(row.provider).name} key again in Settings → AI.`,
      retryable: false,
    });
  return { provider: createCloudProvider(row.provider, secret), model: row.model };
}

/** How much text one question may hold for this teacher's AI, or `most` when there is no smaller limit. */
export async function inputCharsFor(userId: string | null | undefined, most: number): Promise<number> {
  const row = userId ? await activeConnection(userId) : null;
  return row?.provider === 'local' ? Math.min(most, localInputChars(localModelOf(row).contextTokens)) : most;
}

/** Remembers why a key stopped working, so Settings can say so; `null` once it works again. */
export async function noteConnectionProblem(userId: string, provider: string, message: string | null): Promise<void> {
  await getDb()
    .update(aiConnections)
    .set({ problem: message })
    .where(
      and(
        eq(aiConnections.userId, userId),
        eq(aiConnections.provider, provider),
        sql`${aiConnections.problem} is distinct from ${message}`,
      ),
    );
}
