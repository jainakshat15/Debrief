import { expect, test } from '@playwright/test';
import { ELENA, pick, signIn, submitMove, submitSchedule } from './classes-helpers';

/**
 * Teacher flows of `scheduling`, `syllabus` and `planner` on the seeded demo (Elena Brooks, personal workspace,
 * batch "Grade 10-A", subject "English"). Runs on desktop and phone projects; each run uses its own time slot so the
 * two projects don't clash with each other.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const slot = (projectName: string) => {
  // A distinct minute per run and project keeps reruns from clashing with earlier classes.
  const base = projectName === 'phone' ? 13 : 7;
  const minute = (Math.floor(Date.now() / 60_000) % 12) * 5;
  return `${String(base + (Math.floor(Date.now() / 3_600_000) % 5)).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

test('classes list, class page tabs and the 404 for unknown classes', async ({ page }) => {
  await signIn(page, ELENA);
  await page.goto('/teach/classes');
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  await page.getByRole('link', { name: /Persuasive writing: claims and evidence/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Persuasive writing: claims and evidence' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Details & invites' })).toBeVisible();
  await page.getByRole('tab', { name: 'Topics' }).click();
  await expect(page).toHaveURL(/tab=topics/);
  await expect(page.getByRole('heading', { name: 'Argumentative Writing' })).toBeVisible();
  await page.goto('/teach/classes/cls_doesnotexist000000000000000');
  await expect(page.getByText(/not found|could not be found|doesn.t exist/i).first()).toBeVisible();
});

test('schedule a class for a batch, then reschedule it', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/classes');
  await page.getByRole('button', { name: 'Schedule a class' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a class' });
  await dialog.getByRole('button', { name: 'Grade 10-A' }).click();
  const title = `Hooks and openings ${info.project.name} ${Date.now() % 100000}`;
  await dialog.getByLabel('Class title').fill(title);
  await dialog.getByLabel('Start time').fill(slot(info.project.name));
  await dialog.getByRole('textbox', { name: /^Meeting link/ }).fill('https://meet.google.com/abc-defg-hij');
  await expect(dialog.getByText('Detected Google Meet')).toBeVisible();
  await submitSchedule(page);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(page.getByText('Riya Desai')).toBeVisible();
  await expect(page.getByText(/of 4 accepted/)).toBeVisible();

  await page.getByRole('button', { name: 'Reschedule' }).click();
  const move = page.getByRole('dialog', { name: 'Reschedule class' });
  await move.getByLabel('Start time').fill(slot(info.project.name).replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, '0')));
  await submitMove(page);
});

test('validation errors show inline', async ({ page }) => {
  await signIn(page, ELENA);
  await page.goto('/teach/classes');
  await page.getByRole('button', { name: 'Schedule a class' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a class' });
  await dialog.getByRole('button', { name: 'Schedule class' }).click();
  await expect(dialog.getByText('Give the class a title.')).toBeVisible();
  await expect(dialog.getByText('Pick a batch or at least one student to invite.')).toBeVisible();
});

test('calendar shows classes and switches views', async ({ page }) => {
  await signIn(page, ELENA);
  await page.goto('/teach/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await page.getByRole('radio', { name: 'Agenda' }).click();
  await page.getByRole('radio', { name: 'Month' }).click();
  await expect(page.locator('[data-slot="calendar-month"]')).toBeVisible();
});

test('syllabus: edit the outline and import with AI', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/syllabus');
  await expect(page.getByRole('heading', { level: 1, name: 'Syllabus' })).toBeVisible();
  await expect(page.getByLabel('Chapter 1 name')).toHaveValue('Argumentative Writing');
  await page.getByRole('button', { name: 'Import more with AI' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Syllabus text').fill(`Unit 2: Narrative writing ${info.project.name}\n- Show, don't tell\n- Dialogue\n- Pacing`);
  await dialog.getByRole('button', { name: 'Read with AI' }).click();
  await expect(dialog.getByText('New chapter').first()).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Add to outline' }).click();
  await page.getByRole('button', { name: 'Save outline' }).click();
  await expect(page.getByText('Outline saved')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Chapter \d name/ }).last()).toHaveValue(new RegExp(`Narrative writing ${info.project.name}`));
});

test('planner: a slow connection does not wipe a new plan, and the old one can be opened again', async ({ page }) => {
  await signIn(page, ELENA);
  await page.goto('/teach/planner');
  const plans = page.getByRole('list', { name: 'Your plans' }).getByRole('button', { name: /classes/ });
  const existing = (await plans.count()) > 0;
  if (existing) {
    await plans.first().click();
    await expect(page.getByLabel('Plan name')).not.toHaveValue('');
  }
  await page.route(/planner\?.*_rsc=/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await route.continue().catch(() => undefined);
  });
  await page.getByRole('button', { name: 'New plan' }).first().click();
  await expect(page).toHaveURL(/new=1/);
  await page.getByRole('dialog', { name: 'Fill from chapter' }).getByRole('button', { name: 'Close' }).first().click();
  await page.getByLabel('Plan name').fill('Typed at once');
  await page.waitForTimeout(3000);
  await expect(page.getByLabel('Plan name')).toHaveValue('Typed at once');
  if (existing) {
    await plans.first().click();
    await expect(page.getByLabel('Plan name')).not.toHaveValue('Typed at once');
    await expect(page).toHaveURL(/plan=/);
  }
});

test('planner: fill from a chapter and schedule the plan', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/planner');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan classes' })).toBeVisible();
  await page.getByRole('button', { name: 'New plan' }).first().click();
  const fill = page.getByRole('dialog', { name: 'Fill from chapter' });
  await fill.getByRole('button', { name: 'Grade 10-A' }).click();
  await pick(page, /^Chapter/, 'Argumentative Writing');
  // A time no earlier run used, so the rows are ready (not clashing with classes from previous runs).
  const t = Math.floor(Date.now() / 60_000);
  await fill.getByLabel('Time').fill(`${String(6 + (t % 15)).padStart(2, '0')}:${String(Math.floor(t / 15) % 60).padStart(2, '0')}`);
  await fill.getByRole('button', { name: 'Add classes to the plan' }).click();
  await expect(page.getByText(/classes added to the plan/)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Plan name').fill(`Essay plan ${info.project.name} ${Date.now() % 100000}`);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved').first()).toBeVisible();
  await page.getByRole('button', { name: /Schedule all \(\d+\)/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /^Schedule \d+ class/ }).click();
  await expect(page.getByText(/[1-9]\d* classes scheduled/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Scheduled ✓' }).first()).toBeVisible();
});
