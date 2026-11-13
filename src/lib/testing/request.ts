/**
 * Test doubles for request-scoped Next.js APIs. `tests/support/setup.ts` routes `next/headers` and
 * `@/lib/auth/session` here, so tests control the signed-in user and cookies without HTTP.
 */
import type { AuthSession } from '@/lib/auth/session';

interface TestRequestState {
  session: AuthSession | null;
  cookies: Map<string, string>;
  headers: Headers;
}

const state: TestRequestState = { session: null, cookies: new Map(), headers: new Headers() };

export function resetTestRequest(): void {
  state.session = null;
  state.cookies = new Map();
  state.headers = new Headers();
}

export function setTestSession(session: AuthSession | null): void {
  state.session = session;
}

export function getTestSession(): AuthSession | null {
  return state.session;
}

export function setTestCookie(name: string, value: string | null): void {
  if (value === null) state.cookies.delete(name);
  else state.cookies.set(name, value);
}

export function getTestCookie(name: string): string | undefined {
  return state.cookies.get(name);
}

export function setTestHeader(name: string, value: string): void {
  state.headers.set(name, value);
}

/** Minimal `cookies()` store. */
export function testCookieStore() {
  return {
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll: () => [...state.cookies.entries()].map(([name, value]) => ({ name, value })),
    has: (name: string) => state.cookies.has(name),
    set: (name: string, value: string) => {
      state.cookies.set(name, value);
    },
    delete: (name: string) => {
      state.cookies.delete(name);
    },
  };
}

export function testHeaders(): Headers {
  return state.headers;
}
