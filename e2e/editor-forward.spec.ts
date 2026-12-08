import { expect, test } from './fixtures';

// Owner's acceptance change (handoff 8 Dec 2026): in the full editor only, a clear forward action leads from
// Brief to Client questions, from Client questions to Findings, and after Findings a finish action leads to
// the final review details and the export options. The guided flow keeps its own navigation.

test('the full editor walks forward: Brief, Client questions, Findings, then Finish review to the exports', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill('We need a 5-page website for our dental clinic in Pune, launch by 20 March. Budget around 60k. No online payments.');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

  const briefTab = page.getByRole('tab', { name: /Brief/ });
  const questionsTab = page.getByRole('tab', { name: /Client questions|Questions/ });
  const findingsTab = page.getByRole('tab', { name: /Findings/ });
  await expect(briefTab).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Next: Client questions' }).click();
  await expect(questionsTab).toHaveAttribute('aria-selected', 'true');
  await expect(questionsTab).toBeFocused();

  await page.getByRole('button', { name: 'Next: Findings' }).click();
  await expect(findingsTab).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Finish review' }).click();
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Proceed:/ }).click();
  // The questions step deals one card at a time; keeping each for the client (key K) leads to the exports.
  await expect(page.getByRole('heading', { name: 'Client questions', exact: true })).toBeFocused();
  while (await page.locator('.qcard').count()) {
    const text = await page.locator('.qcard__text').textContent();
    await page.keyboard.press('k');
    await expect(page.locator('.qcard__text').filter({ hasText: text! })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: 'Ready to send' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy brief' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy as AI prompt' })).toBeVisible();
});

test('the guided flow keeps its own navigation: no editor forward buttons on its steps', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill('Build a modern website quickly');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Proceed: see what changed/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next: Client questions' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Finish review' })).toHaveCount(0);
});
