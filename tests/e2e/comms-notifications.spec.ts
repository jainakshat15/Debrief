import { expect, test } from '@playwright/test';
import { closeSignedIn, PRIYA, SNEHA, brightPathOrgId, clickUntil, signedIn, useWorkspace } from './comms-helpers';

test.describe('notifications', () => {
  test.afterEach(closeSignedIn);
  test.describe.configure({ timeout: 90_000 });
  test('the teacher sees, filters and clears notifications', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    const orgId = await brightPathOrgId(student);
    const teacher = await signedIn(browser, PRIYA);
    await useWorkspace(teacher, orgId);
    await teacher.goto('/teach/notifications');
    await expect(teacher.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
    await expect(teacher.getByTestId('notification').first()).toBeVisible();
    await clickUntil(
      teacher.getByRole('tab', { name: /Messages/ }),
      teacher.getByTestId('notification').filter({ hasText: 'Sneha' }).first(),
    );
    await teacher.getByRole('tab', { name: /All/ }).click();

    // Desktop and phone runs share the seeded data, so the other run may already have cleared them.
    const unread = async () => (await (await teacher.request.get('/api/notifications/bell')).json()).data.unread;
    await expect(async () => {
      const markAll = teacher.getByRole('button', { name: 'Mark all as read' });
      if (await markAll.isVisible()) await markAll.click();
      expect(await unread()).toBe(0);
    }).toPass({ timeout: 30_000 });
  });

  test('a new message notifies the other person', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    const orgId = await brightPathOrgId(student);
    const teacher = await signedIn(browser, PRIYA);
    await useWorkspace(teacher, orgId);
    await teacher.goto('/teach/messages');
    await clickUntil(
      teacher.locator('[data-conversation]', { hasText: 'Mid-term revision' }),
      teacher.getByTestId('conversation-title').filter({ hasText: 'Mid-term revision' }),
    );
    await teacher.getByRole('textbox', { name: 'Write a message' }).fill(`Room changed to 5 ${Date.now()}`);
    await teacher.getByRole('textbox', { name: 'Write a message' }).press('Enter');
    await expect
      .poll(async () => {
        // A dropped connection is "not yet", not a failure: the poll asks again.
        const res = await student.request.get('/api/notifications/bell').catch(() => null);
        if (!res?.ok()) return false;
        const data = (await res.json()).data as { items: { title: string }[] };
        return data.items.some((i) => i.title.includes('Priya Sharma'));
      })
      .toBe(true);
    await student.goto('/learn/notifications');
    await expect(student.getByTestId('notification').filter({ hasText: 'Priya Sharma' }).first()).toBeVisible();
  });

  test('preferences save straight away', async ({ browser }) => {
    const teacher = await signedIn(browser, PRIYA);
    await teacher.goto('/teach/notifications');
    const digest = teacher.getByRole('switch', { name: /Daily digest email/ });
    await expect(digest).toBeVisible();
    await clickUntil(digest, teacher.getByText(/Daily digest turned (on|off)/));
    await digest.click();
  });
});
