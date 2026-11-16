import { expect, test } from '@playwright/test';

/** Security basics on the real production server (headers, dev tools hidden, safe error bodies, auth redirects). */
test.describe('security basics', () => {
  test('pages and API responses carry the hardening headers', async ({ request }) => {
    for (const url of ['/', '/sign-in', '/api/health']) {
      const res = await request.get(url);
      const h = res.headers();
      expect(h['x-content-type-options'], url).toBe('nosniff');
      expect(h['x-frame-options'], url).toBe('DENY');
      expect(h['referrer-policy'], url).toBe('strict-origin-when-cross-origin');
      expect(h['content-security-policy'], url).toContain("frame-ancestors 'none'");
      expect(h['strict-transport-security'], url).toContain('max-age=');
      expect(h['x-powered-by'], url).toBeUndefined();
    }
  });

  test('the design-system playground is not served in production', async ({ page }) => {
    await page.goto('/dev/ui');
    await expect(page.getByText(/couldn[’']t find that page/i).first()).toBeVisible();
  });

  test('signed-out visitors are sent to sign in from every app section', async ({ page }) => {
    for (const p of ['/teach', '/learn', '/admin', '/institute/brightpath-academy']) {
      await page.goto(p);
      await expect(page, p).toHaveURL(/\/sign-in\?next=/);
    }
  });

  test('API errors are typed JSON without internals', async ({ request }) => {
    const res = await request.get('/api/notifications/bell');
    expect(res.status()).toBe(401);
    const body = (await res.json()) as { ok: boolean; error: { code: string; message: string } };
    expect(body).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(JSON.stringify(body)).not.toMatch(/at \w+ \(|node_modules|SELECT /);
    const bad = await request.post('/api/files/upload-url', {
      data: '{not json',
      headers: { 'content-type': 'application/json' },
    });
    expect([400, 401, 422]).toContain(bad.status());
  });

  test('the cron endpoint needs its secret', async ({ request }) => {
    expect((await request.get('/api/cron/jobs')).status()).toBe(401);
    expect(
      (await request.get('/api/cron/jobs', { headers: { authorization: 'Bearer wrong' } })).status(),
    ).toBe(401);
  });
});
