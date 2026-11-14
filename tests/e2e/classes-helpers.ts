import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Debrief!2026';
export const ELENA = 'elena.brooks@example.com';
export const RIYA = 'riya.desai@student.example';

/** Signs in through the Better Auth API (the sign-in page belongs to another module); cookies land in the page context. */
export async function signIn(page: Page, email: string) {
  const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
}

/** "YYYY-MM-DD" n days from today (local). */
export function dayKey(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Picks an option of a design-system Select (Radix) by its accessible name. */
export async function pick(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

/**
 * Submits the "Schedule a class" dialog. Reruns can leave a class at the same time for the batch; then the server
 * refuses with a clash and the dialog offers "Schedule anyway", which we tick and submit again.
 */
export async function submitSchedule(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Schedule a class' });
  const anyway = dialog.getByRole('checkbox', { name: 'Schedule anyway' });
  await dialog.getByRole('button', { name: /^Schedule class/ }).click();
  // Either it navigates to the new class, or it stays with a clash message.
  await page.waitForURL(/\/teach\/classes\/cls_/, { timeout: 45_000 }).catch(() => undefined);
  if (!/\/teach\/classes\/cls_/.test(page.url())) {
    await anyway.click();
    await dialog.getByRole('button', { name: /^Schedule class/ }).click();
    await page.waitForURL(/\/teach\/classes\/cls_/, { timeout: 45_000 });
  }
}

/** Submits the reschedule dialog, overriding a clash left by an earlier run. */
export async function submitMove(page: Page) {
  const move = page.getByRole('dialog', { name: 'Reschedule class' });
  await move.getByRole('button', { name: 'Move class' }).click();
  const moved = page.getByText(/Class moved/);
  const anyway = move.getByRole('checkbox', { name: 'Move it anyway' });
  await expect(moved.or(anyway).first()).toBeVisible({ timeout: 45_000 });
  if (await anyway.isVisible()) {
    await anyway.click();
    await move.getByRole('button', { name: 'Move class' }).click();
  }
  await expect(moved.first()).toBeVisible({ timeout: 45_000 });
}
