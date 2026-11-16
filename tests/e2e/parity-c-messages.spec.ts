import { expect, test } from '@playwright/test';
import { PRIYA, SNEHA, brightPathOrgId, clickUntil, closeSignedIn, signedIn, useWorkspace } from './comms-helpers';

/** Plan 12 group C: class chats show class_qa questions and recording comments as cards (messaging + class_qa on). */
test.describe('parity C: Q&A cards in class chats', () => {
  test.afterEach(closeSignedIn);
  test.describe.configure({ timeout: 150_000 });

  test('the teacher sees questions (with Reply / Mark resolved) and comment threads with a jump-to-moment chip', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    const orgId = await brightPathOrgId(student);
    const teacher = await signedIn(browser, PRIYA);
    await useWorkspace(teacher, orgId);
    await teacher.goto('/teach/messages');
    await clickUntil(
      teacher.locator('[data-conversation]', { hasText: 'Graphs Deep-Dive' }),
      teacher.getByTestId('conversation-title').filter({ hasText: 'Graphs Deep-Dive' }),
    );
    const cards = teacher.getByTestId('class-chat-card');
    await expect(cards.filter({ hasText: 'Question in class Q&A' }).first()).toBeVisible();
    await expect(cards.filter({ hasText: 'Comments on the recording' }).first()).toBeVisible();
    const waiting = cards.filter({ hasText: 'Waiting for a reply' }).first();
    await expect(waiting.getByRole('button', { name: 'Mark resolved' })).toBeVisible();
    await expect(cards.filter({ hasText: 'Comments on the recording' }).first().getByRole('link', { name: /Open the recording at/ })).toHaveAttribute(
      'href',
      /\/teach\/classes\/cls_.*tab=summary&t=\d+/,
    );
  });

  test('a student sees the shared threads but not classmates’ private questions', async ({ browser }) => {
    const student = await signedIn(browser, SNEHA);
    await student.goto('/learn/messages');
    await clickUntil(
      student.locator('[data-conversation]', { hasText: 'Graphs Deep-Dive' }),
      student.getByTestId('conversation-title').filter({ hasText: 'Graphs Deep-Dive' }),
    );
    const cards = student.getByTestId('class-chat-card');
    await expect(cards.filter({ hasText: 'Comments on the recording' }).first()).toBeVisible();
    // Kabir's private question is not shown to Sneha.
    await expect(student.getByText('Is reverse finishing order always a valid topological order')).toHaveCount(0);
  });
});
