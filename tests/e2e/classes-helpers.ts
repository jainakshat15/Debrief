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
