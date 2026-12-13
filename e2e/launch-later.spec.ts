import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

const MIXED_REQUEST =
  'Build a website with a contact form and booking calendar. No blog.';

test.describe('Improvement 2 — Launch scope vs Later (phase 2)', () => {
  test('Checklist separates Launch scope, Later (phase 2), Not included, persists Move across reload, and all 5 export/copy paths cover them', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(MIXED_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await page.getByRole('tab', { name: /Checklist/i }).click();
    const launchList = page.getByRole('list', { name: 'Deliverables' });
    const excludedList = page.getByRole('list', { name: 'Not included' });
    await expect(launchList).toBeVisible();
    await expect(excludedList).toBeVisible();

    // Move "Booking and appointments" to Later (phase 2)
    await page.getByRole('button', { name: /Move to later.*"Booking and appointments"/i }).click();
    const laterList = page.getByRole('list', { name: 'Later (phase 2)' });
    await expect(laterList).toBeVisible();
    await expect(laterList.getByRole('textbox', { name: /Booking and appointments/ })).toHaveValue('Booking and appointments');

    // Before Finish review, exports are gated; Finish review unlocks all export paths
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.locator('#brief-section').getByText('Later (phase 2):')).toBeVisible();
    await expect(page.locator('#brief-section .brief-later-row').getByText('Booking and appointments', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    // Export path 1: Copy brief
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const copiedBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedBrief).toContain('Contact form');
    expect(copiedBrief).toContain('Booking and appointments');

    // Export path 2: Copy as AI prompt
    const moreSummary = page.locator('#more-exports-disclosure > summary');
    if (!(await page.locator('#more-exports-disclosure').evaluate((el: HTMLDetailsElement) => el.open))) {
      await moreSummary.click();
    }
    await page.getByRole('button', { name: 'Copy as AI prompt' }).click();
    const copiedPrompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedPrompt).toContain('Contact form');
    expect(copiedPrompt).toContain('Booking and appointments');

    // Export path 3: Copy message for the client (Client questions copy)
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Copy as message' }).click();
    const copiedClientMsg = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedClientMsg.trim().length).toBeGreaterThan(20);

    // Export path 4: Markdown (.md) download
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const download = await dlPromise;
    const dlPath = await download.path();
    const mdText = readFileSync(dlPath!, 'utf8');
    expect(mdText).toContain('Contact form');
    expect(mdText).toContain('Booking and appointments');

    // Reload preserves moved Launch/Later placement
    page.once('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /Checklist/i }).click();
    await expect(
      page.getByRole('list', { name: 'Later (phase 2)' }).getByRole('textbox', { name: /Booking and appointments/ }),
    ).toHaveValue('Booking and appointments');

    // Export path 5: Manual-copy fallback when clipboard is denied
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
      });
    });
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const manualBox = page.locator('#manual-copy-textarea');
    await expect(manualBox).toBeVisible();
    expect(await manualBox.inputValue()).toContain('Booking and appointments');

    // Move back to launch
    await page.getByRole('button', { name: /Move to launch.*"Booking and appointments"/i }).click();
    await expect(page.getByRole('list', { name: 'Later (phase 2)' })).toHaveCount(0);
    await expect(
      page.getByRole('list', { name: 'Deliverables' }).getByRole('textbox', { name: /Booking and appointments/ }),
    ).toHaveValue('Booking and appointments');
  });

  test('B8: moves items between Launch and Later directly from the Brief (BriefPage), records in Scope history, and persists across reload', async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .getByLabel('Client request')
      .fill('Build a website with a contact form and booking calendar. Later in phase 2 add a shop.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Move "Booking and appointments" from Launch -> Later directly from BriefPage
    await page.getByRole('button', { name: /Move to later.*"Booking and appointments"/i }).click();
    const featuresRow = page.locator('.bp-row', { hasText: 'Core features' });
    await expect(featuresRow.locator('.bp-row__items')).not.toContainText('Booking and appointments');
    await expect(featuresRow.locator('.brief-later-row')).toContainText('Booking and appointments');
    await expect(page.locator('.scope-history')).toContainText('Moved “Booking and appointments” to Later (phase 2)');

    // Move "Online shop" from Later -> Launch directly from BriefPage
    await page.getByRole('button', { name: /Move to launch.*"Online shop"/i }).click();
    await expect(featuresRow.locator('.bp-row__items')).toContainText('Online shop');
    await expect(featuresRow.locator('.brief-later-row')).not.toContainText('Online shop');
    await expect(page.locator('.scope-history')).toContainText('Moved “Online shop” to Launch scope');

    // Reload preserves both moves on Your brief + Scope change history
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    const reloadedFeatures = page.locator('.bp-row', { hasText: 'Core features' });
    await expect(reloadedFeatures.locator('.bp-row__items')).toContainText('Online shop');
    await expect(reloadedFeatures.locator('.brief-later-row')).toContainText('Booking and appointments');
    await expect(page.locator('.scope-history')).toContainText('Moved “Booking and appointments” to Later (phase 2)');
    await expect(page.locator('.scope-history')).toContainText('Moved “Online shop” to Launch scope');
  });
});
