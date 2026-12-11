import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

test.describe('Optional B13 — Multi-client Saved Briefs & JSON Backup/Restore', () => {
  test('saves multiple clients, switches between them, exports .json backup, and passes axe + mobile overflow checks', async ({
    page,
  }, testInfo) => {
    await page.goto('/');

    // 1. Review Client A and save to local Saved briefs
    await page
      .getByLabel('Client request')
      .fill('Need a bakery website in Pune with menu, cake order form, and launch on 20 March.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Save current brief' }).click();
    await expect(drawer.locator('.saved-briefs__list li')).toHaveCount(1);

    // Zero axe violations inside open drawer
    const axeRes = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
    expect(
      axeRes.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
      `axe on ${testInfo.project.name} Saved briefs drawer`,
    ).toEqual([]);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    await drawer.getByRole('button', { name: 'Close' }).click();

    // 2. Switch to Client B
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    await page
      .getByLabel('Client request')
      .fill('Build a dental clinic website with online appointment booking. Budget 35k.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.locator('.brief-page')).toContainText('35k');

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await drawer.getByRole('button', { name: 'Save current brief' }).click();
    await expect(drawer.locator('.saved-briefs__list li')).toHaveCount(2);

    // 3. Export backup JSON download
    const dlPromise = page.waitForEvent('download');
    await drawer.getByRole('button', { name: /Export backup/i }).click();
    const download = await dlPromise;
    expect(download.suggestedFilename()).toMatch(/^briefready-saved-briefs.*\.json$/i);
    const dlPath = await download.path();
    const backup = JSON.parse(readFileSync(dlPath!, 'utf8')) as {
      format: string;
      entries: { session: { request: string } }[];
    };
    expect(backup.format).toBe('briefready-backup');
    expect(backup.entries).toHaveLength(2);

    // 4. Open Client A from Saved briefs and verify restoration
    const bakeryItem = drawer.locator('.saved-briefs__list li', { hasText: /20 March|menu|bakery/i }).first();
    await bakeryItem.getByRole('button', { name: /^Open\b/i }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator('.brief-page')).toContainText('20 March');
    await expect(page.locator('.brief-page')).not.toContainText('35k');
  });
});
