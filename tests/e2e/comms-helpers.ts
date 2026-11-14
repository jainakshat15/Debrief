import fs from 'node:fs';
import path from 'node:path';
import { expect, type Browser, type Locator, type Page } from '@playwright/test';

export const PASSWORD = 'Debrief!2026';
export const PRIYA = 'priya.sharma@brightpath.example';
export const SNEHA = 'sneha.iyer@student.example';

const AUTH_DIR = path.join('test-results', '.auth-comms');

/**
 * A browser context signed in as `email`. Sessions are cached on disk per run so parallel tests don't trip the
 * sign-in rate limit; a 429 waits for `retry-after` and tries again.
 */
export async function signedIn(browser: Browser, email: string, viewport?: { width: number; height: number }): Promise<Page> {
  const file = path.join(AUTH_DIR, `${email}.json`);
  if (fs.existsSync(file)) {
    const context = await browser.newContext({ storageState: file, ...(viewport ? { viewport } : {}) });
    const page = await context.newPage();
    const s = await page.request.get('/api/auth/get-session');
    if (s.ok() && (await s.json())?.user?.email === email) return page;
    await context.close();
  }
  const context = await browser.newContext(viewport ? { viewport } : {});
  const page = await context.newPage();
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
    if (res.status() === 200) break;
    expect(res.status(), `sign-in for ${email}`).toBe(429);
    const wait = Number(res.headers()['x-retry-after'] ?? res.headers()['retry-after'] ?? 5);
    await page.waitForTimeout(Math.min(Math.max(wait, 1), 20) * 1000);
  }
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  await context.storageState({ path: file });
  return page;
}

/** BrightPath's workspace id, read from a student's conversations (Priya's chats live there, not in her personal workspace). */
export async function brightPathOrgId(student: Page): Promise<string> {
  const res = await student.request.get('/api/messaging/poll?as=student');
  const body = (await res.json()) as { ok: boolean; data: { conversations: { orgId: string }[] } };
  expect(body.ok).toBe(true);
  const orgId = body.data.conversations[0]?.orgId;
  expect(orgId).toBeTruthy();
  return orgId as string;
}

/** Makes BrightPath the teacher's active workspace (the workspace switcher sets the same cookie). */
export async function useWorkspace(page: Page, orgId: string): Promise<void> {
  await page.context().addCookies([{ name: 'debrief_ws', value: orgId, domain: 'localhost', path: '/' }]);
}

/** Clicks until `then` is visible (the first click can land before the page hydrates). */
export async function clickUntil(target: Locator, then: Locator): Promise<void> {
  await expect(async () => {
    await target.click();
    await expect(then).toBeVisible({ timeout: 6000 });
  }).toPass({ timeout: 30_000 });
}
