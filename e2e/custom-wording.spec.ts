import { expect, test } from './fixtures';
import { readFileSync } from 'node:fs';

// Owner's acceptance change (handoff 8 Dec 2026): a separate custom-wording entry for each brief field beside the
// preset choices; the person's wording is told apart from AI picks and source quotes, persists, and is exported.

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const REQUEST = 'We need a website for our bakery in Mysuru with online ordering, launch by 20 March. Budget 50k. No blog.';

test('custom wording in the full editor persists across steps and is copied and downloaded, labelled as the person\'s', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill(REQUEST);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

  // One entry per field, separate from the field's own text.
  await expect(page.locator('.brief-list .custom-wording')).toHaveCount(await page.locator('.brief-list .brief-field').count());
  const deadlineText = page.getByLabel('Deadline', { exact: true });
  const before = await deadlineText.inputValue();
  await page.getByLabel('Your own wording for Deadline').fill('Soft launch for regulars a week earlier');
  await page.getByLabel('Your own wording for Budget').fill('Two milestones of 25k');
  await expect(deadlineText).toHaveValue(before);

  await page.getByRole('button', { name: 'Copy brief' }).first().click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('Your wording: Soft launch for regulars a week earlier');
  expect(clip).toContain('Your wording: Two milestones of 25k');

  // Walk forward to the final review and back: the wording is still there.
  await page.getByRole('button', { name: 'Next: Client questions' }).click();
  await page.getByRole('button', { name: 'Next: Findings' }).click();
  await page.getByRole('button', { name: 'Finish review' }).click();
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Brief', exact: true }).first().click();
  await expect(page.locator('.bp-row__custom', { hasText: 'Soft launch for regulars a week earlier' })).toBeVisible();
  await expect(page.locator('.bp-row__custom').first()).toContainText('Your wording');
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.getByLabel('Your own wording for Deadline')).toHaveValue('Soft launch for regulars a week earlier');

  await page.locator('#more-exports-disclosure > summary').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .md' }).click();
  const file = await (await download).path();
  const md = readFileSync(file!, 'utf8');
  expect(md).toContain('_Your wording:_ Soft launch for regulars a week earlier');
});

test('the guided step keeps a separate custom entry that a tapped preset never overwrites', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill('Build a modern website quickly');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Answer one by one' }).click();
  const custom = page.locator('.guided .custom-wording input');
  await expect(custom).toBeVisible();
  await custom.fill('My own words for this point');
  const chip = page.locator('.guided__chips .chip-btn').first();
  if (await chip.count()) await chip.click();
  await expect(custom).toHaveValue('My own words for this point');
});
