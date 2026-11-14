import type * as NextServer from 'next/server';
import { afterEach, vi } from 'vitest';

/**
 * Global test setup (node project).
 * - `next/headers` → controllable cookies/headers (src/lib/testing/request.ts)
 * - `@/lib/auth/session` → `getSession()` returns the session set with `actAs()` / `setTestSession()`
 * - `next/server` `after()` runs callbacks immediately (tracked so tests can await them); `connection()` resolves
 * - `next/cache` invalidation helpers are no-ops
 */
const pendingAfter: Promise<unknown>[] = [];

vi.mock('next/headers', async () => {
  const req = await import('@/lib/testing/request');
  return {
    cookies: async () => req.testCookieStore(),
    headers: async () => req.testHeaders(),
    draftMode: async () => ({ isEnabled: false, enable: () => undefined, disable: () => undefined }),
  };
});

vi.mock('@/lib/auth/session', async () => {
  const req = await import('@/lib/testing/request');
  return { getSession: async () => req.getTestSession() };
});

vi.mock('next/server', async (importOriginal) => {
  const original = await importOriginal<typeof NextServer>();
  return {
    ...original,
    after: (task: (() => unknown) | Promise<unknown>) => {
      pendingAfter.push(Promise.resolve().then(() => (typeof task === 'function' ? task() : task)));
    },
    connection: async () => undefined,
  };
});

vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  updateTag: () => undefined,
  refresh: () => undefined,
  cacheLife: () => undefined,
  cacheTag: () => undefined,
  unstable_cache: <T>(fn: T) => fn,
}));

/** Await callbacks scheduled with `after()` during the test. */
export async function flushAfter(): Promise<void> {
  while (pendingAfter.length) await Promise.allSettled(pendingAfter.splice(0));
}

afterEach(async () => {
  await flushAfter();
  const req = await import('@/lib/testing/request');
  req.resetTestRequest();
});
