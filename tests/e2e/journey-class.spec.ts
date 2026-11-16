import { expect, test, type Page } from '@playwright/test';
import { submitSchedule } from './classes-helpers';
import { ACCOUNTS, asUser, clickUntil } from './helpers';

/**
 * The core loop across roles, on fake Recall + fake AI: Elena schedules a class for Grade 10-A → sends the recording
 * bot → the fake bot joins, records and finishes (webhook-equivalent polling) → the class needs review → quick review
 * → Debrief writes the summary and content → Elena shares it → Riya watches the summary and asks about a moment →
 * Elena answers in Questions → Riya sees the answer.
 * Runs once (desktop): it creates a class and drives the bot lifecycle, which takes about a minute.
 */
test.describe.configure({ mode: 'serial', timeout: 420_000 });

let classPath = '';
const title = `Journey class ${Date.now().toString(36)}`;
const question = `Can you repeat the point at this moment? ${Date.now().toString(36)}`;
const answer = `Sure: the claim comes first, then the evidence. ${Date.now().toString(36)}`;

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'One run is enough: the journey mutates shared demo data.');
});

/** Reloads until `locator` shows (server state changes in the background: bot, jobs). */
async function reloadUntil(page: Page, locator: ReturnType<Page['getByText']>, timeout: number) {
  await expect(async () => {
    await page.reload();
    await expect(locator.first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout, intervals: [2_000, 4_000, 6_000] });
}

test('teacher schedules a class and records it with the bot', async ({ browser }) => {
  const teacher = await asUser(browser, ACCOUNTS.elena);
  await teacher.goto('/teach/classes');
  await teacher.getByRole('button', { name: 'Schedule a class' }).first().click();
  const dialog = teacher.getByRole('dialog', { name: 'Schedule a class' });
  await dialog.getByRole('button', { name: 'Grade 10-A' }).click();
  await dialog.getByLabel('Class title').fill(title);
  // A slot later today/tomorrow that no other spec uses.
  await dialog
    .getByLabel('Start time')
    .fill(
      `${String(17 + (Date.now() % 5)).padStart(2, '0')}:${String(((Date.now() / 60_000) % 12) | 0).padStart(2, '0')}`,
    );
  await dialog.getByRole('textbox', { name: /^Meeting link/ }).fill('https://meet.google.com/jny-defg-hij');
  await submitSchedule(teacher);
  await expect(teacher.getByRole('heading', { level: 1, name: title })).toBeVisible();
  classPath = new URL(teacher.url()).pathname;

  // Starting early: send the bot now. The fake bot joins, records ~30 s and finishes.
  await teacher.goto(`${classPath}?tab=recording`);
  await teacher.getByRole('button', { name: 'Send the bot now' }).click();
  await expect(teacher.getByText(/bot|joining|recording/i).first()).toBeVisible();

  // Processed → the class asks for the quick review.
  await teacher.goto(`${classPath}?tab=summary`);
  await reloadUntil(teacher, teacher.getByRole('heading', { name: 'A few quick questions' }), 240_000);
});

test('teacher runs the quick review, Debrief writes the summary and content, and the teacher shares it', async ({
  browser,
}) => {
  test.skip(!classPath, 'needs the recorded class');
  const teacher = await asUser(browser, ACCOUNTS.elena);
  await teacher.goto(`${classPath}?tab=summary`);
  await teacher.getByRole('radio', { name: /Let AI decide/ }).click();
  await teacher.getByRole('textbox', { name: 'Notes for the AI' }).fill('Focus on claims and evidence.');
  await teacher.getByRole('button', { name: 'Write summary and content' }).click();

  // Generation runs as jobs; the summary replaces the review form.
  const share = teacher.getByRole('button', { name: /^Share/ });
  await reloadUntil(teacher, share, 180_000);
  await share.first().click();
  const confirm = teacher.getByRole('dialog');
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByRole('button', { name: /^Share/ }).click();
  }
  await expect(teacher.getByText(/Shared with Grade 10-A/).first()).toBeVisible({ timeout: 30_000 });

  // The class's learning content was created too.
  await teacher.goto(`${classPath}?tab=content`);
  await expect(teacher.getByText(/Quiz|Flashcards/).first()).toBeVisible({ timeout: 30_000 });
});

test('student watches the summary and asks about a moment; teacher answers; student sees the answer', async ({
  browser,
}) => {
  test.skip(!classPath, 'needs the shared class');
  const classId = classPath.split('/').pop();
  const student = await asUser(browser, ACCOUNTS.riya);
  await student.goto(`/learn/classes/${classId}?tab=summary`);
  await expect(student.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await clickUntil(
    student.getByRole('button', { name: /Ask about \d+:\d\d/ }).first(),
    student.getByLabel('Your question'),
  );
  await student.getByLabel('Your question').fill(question);
  await student.getByRole('button', { name: 'Send question' }).click();
  await expect(student.getByText(/Question sent to Elena/)).toBeVisible();

  const teacher = await asUser(browser, ACCOUNTS.elena);
  await teacher.goto('/teach/questions');
  await expect(teacher.getByText(question)).toBeVisible();
  // The smallest block holding both this question and its answer box.
  const card = teacher
    .locator('main *')
    .filter({ has: teacher.getByText(question) })
    .filter({ has: teacher.getByRole('button', { name: 'Send answer' }) })
    .last();
  await card.getByRole('textbox', { name: 'Answer to Riya Desai' }).fill(answer);
  await card.getByRole('button', { name: 'Send answer' }).click();
  await expect(teacher.getByText(answer)).toBeVisible();

  await student.goto('/learn/questions');
  await expect(student.getByText(question)).toBeVisible();
  await expect(student.getByText(answer)).toBeVisible();
});
