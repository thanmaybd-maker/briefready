import { expect, test } from './fixtures';

// Owner's acceptance rule (handoff 8 Dec 2026, 21:30): an ordinary browser refresh from a workspace step clears
// the active brief and returns to the blank paste-request page, without replaying the intro. This replaces the
// earlier keep-current-step behaviour. Runs in both projects (desktop and mobile).

test('a refresh from a workspace step clears the brief and shows the blank paste page, with no intro replay', async ({ page }) => {
  // Look like a real browser for this test, so the intro follows its once-per-session rule instead of the
  // automation switch that hides it everywhere else.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));
  await page.goto('/');
  const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
  await expect(intro).toBeVisible();
  await page.getByRole('button', { name: /Skip intro/ }).click();
  await expect(intro).toHaveCount(0);

  const input = page.getByLabel('Client request');
  await input.fill('Build a website for our pottery studio, launch by 12 March. No blog.');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/tab=/);

  await page.reload();
  await expect(page.getByLabel('Client request')).toBeVisible();
  await expect(page.getByLabel('Client request')).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toHaveCount(0);
  await expect(intro).toHaveCount(0);
  await expect(page).not.toHaveURL(/tab=/);
});

test('a refresh on a fresh page keeps the blank paste page and nothing else changes', async ({ page }) => {
  await page.goto('/');
  await page.reload();
  await expect(page.getByLabel('Client request')).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
});
