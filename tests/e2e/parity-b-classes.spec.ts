import { expect, test } from '@playwright/test';
import { ELENA, signIn, submitSchedule } from './classes-helpers';
import { expectNoHorizontalScroll } from './helpers';

/**
 * Plan 12 group B (classes and planner): "Start class now" on an upcoming class, and the planner's video platform
 * picker and per-row pre-class material. Elena on the seeded demo (fake Recall).
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const slot = (projectName: string) => {
  const base = projectName === 'phone' ? 21 : 19;
  const minute = (Math.floor(Date.now() / 60_000) % 12) * 5;
  return `${String(base).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

test('start an upcoming class now', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/classes');
  await page.getByRole('button', { name: 'Schedule a class' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a class' });
  await dialog.getByRole('button', { name: 'Grade 10-A' }).click();
  const title = `Start early ${info.project.name} ${Date.now() % 100000}`;
  await dialog.getByLabel('Class title').fill(title);
  await dialog.getByLabel('Start time').fill(slot(info.project.name));
  await dialog.getByRole('textbox', { name: /^Meeting link/ }).fill('https://meet.google.com/abc-defg-hij');
  await submitSchedule(page);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

  await page.getByRole('button', { name: 'Start class now' }).click();
  const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: /Start .* now\?/ }));
  await expect(confirm.getByText(/recording bot joins the meeting straight away/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Start class now' }).click();
  await expect(page.getByText(/Class started\./).first()).toBeVisible();
  // Started: the button is gone (the start time is now).
  await expect(page.getByRole('button', { name: 'Start class now' })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('planner: pick the video platform, check the link, attach pre-class material', async ({ page }, info) => {
  await signIn(page, ELENA);
  await page.goto('/teach/planner?new=1', { waitUntil: 'networkidle' });
  // "New plan" opens the fill dialog; close it and add a row by hand.
  await page.getByRole('button', { name: 'New plan' }).first().click();
  await page.keyboard.press('Escape');
  await page.getByLabel('Plan name').fill(`Platform plan ${info.project.name} ${Date.now().toString(36)}`);

  await page.getByRole('combobox', { name: 'Video platform' }).click();
  await page.getByRole('option', { name: 'Zoom' }).click();
  const link = page.getByRole('textbox', { name: /^Zoom link/ });
  await link.fill('https://meet.google.com/abc-defg-hij');
  await expect(page.getByText(/That isn’t a Zoom meeting link/)).toBeVisible();
  await link.fill('https://zoom.us/j/1234567890');
  await expect(page.getByText(/That isn’t a Zoom meeting link/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Add class' }).click();
  await page.getByLabel('Title of class 1').fill('Pre-read day');
  await page.getByRole('button', { name: /Attach pre-class material to class 1/ }).click();
  await page.getByRole('menuitem', { name: 'From your library…' }).click();
  const pickDialog = page.getByRole('dialog', { name: 'Pre-class material' });
  await pickDialog.getByRole('combobox').click();
  await page.getByRole('option').first().click();
  await pickDialog.getByRole('button', { name: 'Attach' }).click();
  await expect(page.getByRole('button', { name: /Remove the material from class 1/ })).toBeVisible();

  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved').first()).toBeVisible();
  await expect(page).toHaveURL(/plan=pln_/);
  // Reload: the platform, link and material come back.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('textbox', { name: /^Zoom link/ })).toHaveValue('https://zoom.us/j/1234567890');
  await expect(page.getByRole('button', { name: /Remove the material from class 1/ })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
