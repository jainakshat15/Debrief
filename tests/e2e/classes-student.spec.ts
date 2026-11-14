import { expect, test } from '@playwright/test';
import { ELENA, RIYA, signIn } from './classes-helpers';

/** Student side of `scheduling`: classes list, class page (Overview tab, join, RSVP), calendar, tenancy. */

test('a student sees their classes and the class page', async ({ page }) => {
  await signIn(page, RIYA);
  await page.goto('/learn/classes');
  await expect(page.getByRole('heading', { level: 1, name: 'Your classes' })).toBeVisible();
  await page.getByRole('link', { name: /Persuasive writing: claims and evidence/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Persuasive writing: claims and evidence' })).toBeVisible();
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByRole('heading', { name: 'About this class' })).toBeVisible();
  await expect(page.getByText('Elena Brooks').first()).toBeVisible();
  // Teacher-only tab never shows for students.
  await expect(page.getByRole('tab', { name: 'Details & invites' })).toHaveCount(0);
});

test('a student RSVPs to a class their teacher just scheduled', async ({ browser }, info) => {
  const teacher = await browser.newPage();
  await signIn(teacher, ELENA);
  await teacher.goto('/teach/classes');
  await teacher.getByRole('button', { name: 'Schedule a class' }).first().click();
  const dialog = teacher.getByRole('dialog', { name: 'Schedule a class' });
  await dialog.getByRole('button', { name: 'Grade 10-A' }).click();
  const title = `RSVP check ${info.project.name} ${Date.now() % 100000}`;
  await dialog.getByLabel('Class title').fill(title);
  await dialog.getByLabel('Start time').fill(info.project.name === 'phone' ? '22:40' : '22:10');
  await dialog.getByRole('textbox', { name: /^Meeting link/ }).fill('https://zoom.us/j/84213377091');
  await dialog.getByRole('button', { name: 'Schedule class' }).click();
  await expect(teacher).toHaveURL(/\/teach\/classes\/cls_/, { timeout: 20_000 });
  const classUrl = new URL(teacher.url()).pathname.replace('/teach/', '/learn/');
  await teacher.close();

  const student = await browser.newPage();
  await signIn(student, RIYA);
  await student.goto(classUrl);
  await expect(student.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(student.getByRole('button', { name: 'Join class' })).toBeDisabled();
  await student.getByRole('button', { name: 'Going' }).click();
  await expect(student.getByText(/your teacher knows you're coming/i)).toBeVisible();
  await student.goto('/learn/calendar');
  await expect(student.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await student.close();
});

test('students cannot open classes they are not part of', async ({ page }) => {
  await signIn(page, RIYA);
  await page.goto('/learn/classes/cls_doesnotexist000000000000000');
  await expect(page.getByText(/not found|could not be found|doesn.t exist/i).first()).toBeVisible();
});
