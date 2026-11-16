import { expect, test } from '@playwright/test';
import { ACCOUNTS, asUser } from './helpers';

/**
 * Quiz with difficulty levels across roles: Elena builds a timed two-question quiz (one easy, one hard), shares it
 * with Grade 10-A; Riya takes it against the server timer, gets the easy one right and the hard one wrong, and the
 * results show the score by difficulty; Elena sees Riya's attempt.
 */
test.describe.configure({ timeout: 240_000 });

test('timed quiz with difficulty: build → share → take → results by difficulty', async ({
  browser,
}, info) => {
  const title = `Difficulty check ${Date.now().toString(36)}${info.project.name.slice(0, 1)}`;
  const teacher = await asUser(browser, ACCOUNTS.elena);
  await teacher.goto('/teach/quizzes/new');
  await teacher.getByPlaceholder('e.g. Shortest paths check-in').fill(title);
  await teacher.getByText('Whole quiz', { exact: true }).click();

  await teacher.getByRole('button', { name: 'True or false', exact: true }).first().click();
  await teacher.getByPlaceholder('Write the question').nth(0).fill('A thesis states a position.');
  await teacher.getByRole('button', { name: 'True or false', exact: true }).first().click();
  await teacher.getByPlaceholder('Write the question').nth(1).fill('A counter-argument weakens every essay.');

  for (const [n, level] of [
    [1, 'Easy'],
    [2, 'Hard'],
  ] as const) {
    const picker = teacher.getByRole('radiogroup', { name: `Difficulty of question ${n}` });
    await picker.getByRole('radio', { name: level }).click();
  }
  // Question 2's correct answer is False.
  const q2 = teacher.getByRole('group', { name: 'Options for question 2' });
  if (await q2.count()) await q2.getByLabel(/False.*correct|Option 2 is the correct answer/).click();
  await teacher.getByRole('button', { name: 'Save quiz' }).first().click();
  await teacher.waitForURL(/\/teach\/quizzes\/cnt_[0-9a-z]+$/);
  const itemId = teacher.url().split('/').pop() ?? '';

  await teacher.goto(`/teach/library/${itemId}?share=1`);
  const dialog = teacher.getByRole('dialog');
  await dialog.getByText('Grade 10-A', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Share with Grade 10-A' }).click();
  await expect(dialog).toBeHidden();

  const student = await asUser(browser, ACCOUNTS.riya);
  await student.goto(`/learn/quizzes/${itemId}`);
  await student.getByRole('button', { name: 'Start quiz' }).click();
  await student.waitForURL(/\/take\//);
  await expect(student.getByRole('timer')).toBeVisible();
  await student.getByRole('radio', { name: 'True' }).click(); // Q1 right
  await expect(student.getByText('Saved', { exact: true })).toBeVisible();
  await student.getByRole('button', { name: /^Question 2/ }).click();
  await student.getByRole('radio', { name: 'True' }).click(); // Q2 wrong
  await expect(student.getByText('Saved', { exact: true })).toBeVisible();
  await student.getByRole('button', { name: 'Submit quiz' }).last().click();
  await student.waitForURL(/\/results\//);
  await expect(student.getByText('1 of 2 correct')).toBeVisible();

  const byLevel = student.getByRole('list', { name: 'Score by difficulty' });
  await expect(byLevel).toBeVisible();
  await expect(byLevel.getByRole('listitem').filter({ hasText: 'Easy' })).toContainText('1/1');
  await expect(byLevel.getByRole('listitem').filter({ hasText: 'Hard' })).toContainText('0/1');

  await teacher.goto(`/teach/quizzes/${itemId}`);
  await expect(teacher.getByRole('cell', { name: 'Riya Desai' })).toBeVisible();
});
