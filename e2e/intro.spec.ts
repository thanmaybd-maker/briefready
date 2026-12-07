import { expect, test, type Page } from './fixtures';

// The opening intro is skipped under automation; ?intro=1 forces it on.

const ROOM_ACTIONS = ['Read it word by word', 'Take a second look', 'Write the brief', 'Open BriefReady'];

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function walkThrough(page: Page) {
  await page.getByRole('button', { name: 'Take the tour' }).click({ timeout: 20_000 });
  for (const name of ROOM_ACTIONS) {
    await page.getByRole('button', { name }).click({ timeout: 10_000 });
  }
}

test.describe('Opening intro', () => {
  test('stays out of the way under automation unless forced', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
  });

  test('Esc skips straight to a usable app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);
    const input = page.getByLabel('Client request');
    await input.fill('Need a logo');
    await expect(input).toHaveValue('Need a logo');
    expect(errors).toEqual([]);
  });

  test('Start a brief flies through the window onto the app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    await page.getByRole('button', { name: 'Start a brief' }).click({ timeout: 20_000 });
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await page.getByLabel('Client request').fill('Need a logo');
    expect(errors).toEqual([]);
  });

  test('the tour goes room by room and lands on the app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    await walkThrough(page);
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reduced motion cuts between scenes and still reaches the app', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/?intro=1');
    await walkThrough(page);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await context.close();
  });
});
