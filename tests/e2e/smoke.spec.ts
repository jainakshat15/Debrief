import { expect, test } from '@playwright/test';

test.describe('smoke', () => {
  test('health endpoint reports ok', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, data: { status: 'ok', db: 'ok' } });
    expect(res.headers()['x-request-id']).toMatch(/^req_/);
  });

  test('home page renders', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.locator('body')).toBeVisible();
  });

  test('a seeded teacher can sign in through the auth API', async ({ request }) => {
    const res = await request.post('/api/auth/sign-in/email', {
      data: { email: 'priya.sharma@brightpath.example', password: 'Debrief!2026' },
    });
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ user: { email: 'priya.sharma@brightpath.example' } });
    const session = await request.get('/api/auth/get-session');
    expect(await session.json()).toMatchObject({ user: { name: 'Priya Sharma' } });
  });

  test('wrong password is rejected', async ({ request }) => {
    const res = await request.post('/api/auth/sign-in/email', {
      data: { email: 'priya.sharma@brightpath.example', password: 'wrong-password' },
    });
    expect(res.status()).toBe(401);
  });

  // The sign-in page is built in phase 2 (plan 03-platform-ui); see docs/plans/backlog.md.
  test.fixme('sign-in page renders', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
  });
});
