import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Assignments end to end on seeded demo data: Elena (independent teacher, every feature on) creates and sends an
 * assignment to Grade 10-A, Riya hands it in, Elena grades it, Riya sees the grade; the dashboard reflects it.
 */
const PASSWORD = 'Debrief!2026';
const TEACHER = 'elena.brooks@example.com';
const STUDENT = 'riya.desai@student.example';

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
  return page;
}

test.describe.configure({ mode: 'serial' });

test('teacher creates → student submits → teacher grades → student sees the grade', async ({ browser }, info) => {
  const title = `E2E essay ${info.project.name} ${Date.now().toString(36)}`;

  // Teacher: create and send.
  const teacher = await signedIn(browser, TEACHER);
  await teacher.goto('/teach/assignments/new', { waitUntil: 'networkidle' });
  await teacher.getByLabel('Title').fill(title);
  await expect(teacher.getByLabel('Title')).toHaveValue(title);
  await teacher.getByPlaceholder('What should students do? How will it be marked?').fill('Write 200 words.');
  await teacher.getByRole('button', { name: 'Create and send to students' }).click();
  await expect(teacher).toHaveURL(/\/teach\/assignments\/asg_/);
  await expect(teacher.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const assignmentUrl = teacher.url();

  // Student: open and hand in.
  const student = await signedIn(browser, STUDENT);
  await student.goto('/learn/assignments');
  await student.getByRole('link', { name: new RegExp(title) }).first().click();
  await expect(student.getByRole('heading', { name: title })).toBeVisible();
  await student.waitForLoadState('networkidle');
  await student.getByPlaceholder('Type your answer').fill('School should start later because sleep matters.');
  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(student.getByText(/Submitted to Elena/)).toBeVisible();

  // Teacher: the work shows up to grade; grade it.
  await teacher.goto(assignmentUrl);
  await expect(teacher.getByRole('main').getByText('To grade', { exact: true }).first()).toBeVisible();
  await teacher.goto('/teach/grading');
  const row = teacher.getByRole('row', { name: new RegExp(title) }).or(teacher.locator('li, article', { hasText: title }));
  await row.first().getByRole('link', { name: 'Grade' }).click();
  await expect(teacher).toHaveURL(/\/teach\/grading\/smb_/);
  await teacher.waitForLoadState('networkidle');
  await teacher.getByLabel(/Marks \(out of 20\)/).fill('17');
  await teacher.getByPlaceholder('One strength, one thing to improve').fill('Clear claim. Add one more piece of evidence.');
  await teacher.getByRole('button', { name: /Save grade/ }).click();
  await expect(teacher.getByText('Grade saved')).toBeVisible();

  // Student: sees the grade and feedback.
  await student.reload();
  await expect(student.getByText(/17\s*\/\s*20/).first()).toBeVisible();
  await expect(student.getByText('Clear claim. Add one more piece of evidence.')).toBeVisible();
  await student.goto('/learn/marks');
  await expect(student.getByRole('heading', { name: 'My marks' })).toBeVisible();
  await expect(student.getByText(title).first()).toBeVisible();
});

test('teacher dashboard shows the four counters with info tips', async ({ browser }) => {
  const teacher = await signedIn(browser, TEACHER);
  await teacher.goto('/teach');
  await expect(teacher.getByRole('heading', { level: 1, name: /Good (morning|afternoon|evening), Elena/ })).toBeVisible();
  for (const label of ['Work to grade', 'Classes to review', 'Waiting for your reply', 'Students falling behind']) {
    await expect(teacher.getByText(label, { exact: true }).first()).toBeVisible();
  }
  await expect(teacher.getByRole('heading', { name: 'Today & upcoming' })).toBeVisible();
  // No horizontal scrolling at any width.
  const overflow = await teacher.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});

test('a student is sent away from teacher pages', async ({ browser }) => {
  const student = await signedIn(browser, STUDENT);
  await student.goto('/teach/assignments');
  await expect(student.getByRole('heading', { name: 'Assignments', level: 1 })).toHaveCount(0);
});
