import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { PATHNAME_HEADER } from '@/lib/request-path';
import { actAs, makeUser } from '@/lib/testing';
import { setTestHeader } from '@/lib/testing/request';
import { TeacherShell } from './teacher-shell';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

function redirectTarget(error: unknown): string | null {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT') ? (digest.split(';')[2] ?? null) : null;
}

async function render(path: string | null): Promise<string | null> {
  if (path !== null) setTestHeader(PATHNAME_HEADER, path);
  try {
    await TeacherShell({ children: null });
    return null;
  } catch (error) {
    const target = redirectTarget(error);
    if (target === null) throw error;
    return target;
  }
}

describe('TeacherShell gates on the server', () => {
  it('sends signed-out visitors to sign-in with the page they wanted', async () => {
    expect(await render('/teach/classes')).toBe('/sign-in?next=%2Fteach%2Fclasses');
  });

  it('redirects a teacher who has not finished setup to onboarding before anything renders', async () => {
    const user = await makeUser();
    actAs(user);
    expect(await render('/teach/classes')).toBe('/teach/onboarding');
    expect(await render('/teach/onboarding')).toBeNull();
    expect(await render('/teach/onboarding/features')).toBeNull();
  });
});
