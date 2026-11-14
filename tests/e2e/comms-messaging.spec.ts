import { expect, test } from '@playwright/test';
import { closeSignedIn, PRIYA, SNEHA, brightPathOrgId, clickUntil, signedIn, useWorkspace } from './comms-helpers';

test.describe('messaging', () => {
  test.afterEach(closeSignedIn);
  test.describe.configure({ timeout: 90_000 });
  test('a teacher and a student talk in near real time', async ({ browser, isMobile }) => {
    const viewport = isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const student = await signedIn(browser, SNEHA, viewport);
    const orgId = await brightPathOrgId(student);
    const teacher = await signedIn(browser, PRIYA, viewport);
    await useWorkspace(teacher, orgId);

    await teacher.goto('/teach/messages');
    await expect(teacher.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await clickUntil(
      teacher.locator('[data-conversation]', { hasText: 'Sneha Iyer' }),
      teacher.getByTestId('conversation-title').filter({ hasText: 'Sneha Iyer' }),
    );

    const text = `Friday is fine ${Date.now()}`;
    await teacher.getByRole('textbox', { name: 'Write a message' }).fill(text);
    await teacher.getByRole('textbox', { name: 'Write a message' }).press('Enter');
    await expect(teacher.getByTestId('message').filter({ hasText: text })).toBeVisible({ timeout: 30_000 });

    await student.goto('/learn/messages');
    await clickUntil(
      student.locator('[data-conversation]', { hasText: 'Priya Sharma' }),
      student.getByTestId('message').filter({ hasText: text }),
    );

    // The student replies; the teacher's open chat picks it up by polling.
    const reply = `Thank you, Ma’am ${Date.now()}`;
    await student.getByRole('textbox', { name: 'Write a message' }).fill(reply);
    await student.getByRole('button', { name: 'Send' }).click();
    await expect(teacher.getByTestId('message').filter({ hasText: reply })).toBeVisible({ timeout: 30_000 });
  });

  test('the student can only message their teachers', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    await student.goto('/learn/messages');
    const dialog = student.getByRole('dialog', { name: 'Message a teacher' });
    await clickUntil(student.getByRole('button', { name: 'New message' }).first(), dialog);
    await expect(dialog.getByText('Priya Sharma')).toBeVisible();
    await expect(dialog.getByText('Aarav Patel')).toHaveCount(0);
  });

  test('chat details: mute and the batch chat', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    const orgId = await brightPathOrgId(student);
    const teacher = await signedIn(browser, PRIYA);
    await useWorkspace(teacher, orgId);
    await teacher.goto('/teach/messages');
    await clickUntil(
      teacher.locator('[data-conversation]', { hasText: 'DSA Batch 7' }),
      teacher.getByText(/Everyone in DSA Batch 7 is in this chat/),
    );
    await clickUntil(
      teacher.getByRole('button', { name: 'Chat details' }),
      teacher.getByText('Students added to the batch later join this chat automatically.'),
    );
    await expect(teacher.getByRole('switch', { name: /Only teachers can post/ })).toBeVisible();
  });
});
