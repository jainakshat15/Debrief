import { expect, test } from '@playwright/test';
import { closeSignedIn, SNEHA, signedIn } from './comms-helpers';

test.describe('student home', () => {
  test.afterEach(closeSignedIn);
  test('shows the blocks of the features the teachers have on', async ({ browser }) => {
    test.setTimeout(90_000);
    const student = await signedIn(browser, SNEHA);
    await student.goto('/learn');
    await expect(student.getByRole('heading', { name: 'Hi Sneha', level: 1 })).toBeVisible();
    await expect(student.locator('[data-widget="student_portal.overview"]')).toBeVisible();
    await expect(student.locator('[data-widget="student_portal.your-classes"]')).toBeVisible();
    await expect(student.locator('[data-widget="messaging.unread-messages"]')).toBeVisible();
    await expect(student.locator('[data-widget="student_portal.your-batches"]')).toContainText('DSA Batch 7');
    // No horizontal scroll at phone width.
    const overflow = await student.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('signed-out visitors are sent to sign in', async ({ page }) => {
    await page.goto('/learn/messages', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/sign-in\?next=/, { timeout: 30_000 });
  });
});
