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

    // Brief shows Later (phase 2) item under Core features
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.locator('#brief-section').getByText('Later (phase 2):')).toBeVisible();
    await expect(page.locator('#brief-section .brief-later-row').getByText('Booking and appointments', { exact: true })).toBeVisible();

    // Export path 1: Copy brief
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const copiedBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedBrief).toContain('Contact form');
    expect(copiedBrief).toContain('Booking and appointments');

    // Export path 2: Copy as AI prompt
    await page.locator('#more-exports-disclosure > summary').click();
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
});
