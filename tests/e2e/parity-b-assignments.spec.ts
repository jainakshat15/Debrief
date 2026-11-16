import { expect, test } from '@playwright/test';
import { ELENA, signIn } from './classes-helpers';
import { expectNoHorizontalScroll } from './helpers';

/**
 * Plan 12 group B (assignments): "Draft with AI" in the assignment form, per-row Remind on the tracking page (once a
 * day per student) and the class Submissions grid with per-column "Remind N" and summary / content columns.
 * Elena (independent teacher, every feature on) on the seeded demo; AI is the fake provider.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

test('draft an assignment with AI from a class, send it, remind one student, then the class grid', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/assignments/new', { waitUntil: 'networkidle' });

  // Link a class: the button then drafts "from this class".
  await page.getByRole('combobox', { name: 'Class' }).click();
  const firstClass = page.getByRole('option').nth(1);
  const classLabel = (await firstClass.textContent())?.split(' · ')[0]?.trim() ?? '';
  await firstClass.click();
  await page.getByRole('button', { name: /Draft with AI from this class/ }).click();
  await page.getByRole('menuitem', { name: 'Practice problems' }).click();
  await expect(page.getByText('Draft ready. Edit anything before sending.')).toBeVisible();
  await expect(page.getByLabel('Title')).not.toHaveValue('');
  await expect(page.getByPlaceholder('What should students do? How will it be marked?')).toHaveValue(/\S/);

  const title = `Drafted ${info.project.name} ${Date.now().toString(36)}`;
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Create and send to students' }).click();
  await expect(page).toHaveURL(/\/teach\/assignments\/asg_/);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

  // Per-row Remind: the first student who owes the work.
  const remind = page.getByRole('button', { name: /^Remind (?!\d)\S/ }).first();
  await remind.click();
  await expect(page.getByText(/Reminder sent to 1 student|Already reminded today|haven’t joined the student portal/).first()).toBeVisible();
  await expect(page.getByText('Reminded today').first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  // The class's Submissions grid has the assignment with a "Remind N" for the rest.
  await page.getByRole('link', { name: classLabel }).first().click();
  await expect(page).toHaveURL(/\/teach\/classes\/cls_/);
  await page.getByRole('tab', { name: 'Submissions' }).click();
  await expect(page).toHaveURL(/tab=submissions/);
  await expect(page.getByRole('columnheader', { name: new RegExp(title.slice(0, 12)) })).toBeVisible();
  await expect(page.getByText('Work done')).toBeVisible();
  const column = page.getByRole('button', { name: new RegExp(`Remind \\d+ students about ${title}`) });
  if (await column.count()) {
    await column.click();
    await expect(page.getByText(/Reminder sent to|Already reminded today|haven’t joined/).first()).toBeVisible();
  }
});
