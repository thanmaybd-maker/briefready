import { expect, test } from '@playwright/test';

// Opening composition and filter empty state from the 6 Dec design mockup.

test.describe('Opening composition', () => {
  test('first frame: title, typable composer and the complete example are visible at once', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    const example = page.locator('.opening-example__quote');
    await expect(example).toHaveText('“Build a modern website quickly.”');
    await expect(page.getByText('What date should the website go live?')).toBeVisible();

    // The composer accepts typing immediately, while the underline may still be drawing.
    const input = page.getByLabel('Client request');
    await input.click();
    await page.keyboard.type('Need a logo');
    await expect(input).toHaveValue('Need a logo');

    // The underline is decoration only: the word itself is plain, selectable text.
    const word = page.locator('.example-mark');
    await expect(word).toHaveText('quickly');
    const userSelect = await word.evaluate((el) => getComputedStyle(el).userSelect);
    expect(userSelect).not.toBe('none');
    const afterBorder = await word.evaluate((el) => getComputedStyle(el, '::after').borderBottomStyle);
    expect(afterBorder).toBe('dashed');
  });

  test('reduced motion shows the finished underline immediately', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/');
    const transform = await page
      .locator('.example-mark')
      .evaluate((el) => getComputedStyle(el, '::after').transform);
    expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(transform);
    await context.close();
  });

  test('Try this request runs the real sample path', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
    await expect(page.locator('#review-details')).toContainText('1 of 12 decisions settled');
    await expect(page.locator('#proof-ledger .proof-text')).toHaveText('Build a modern website quickly');
  });

  test('Try this request asks before replacing a typed request', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('We need a booking app for our salon');
    await page.getByRole('button', { name: 'Try this request' }).click();
    await expect(page.getByText('Replace the request you typed with this sample?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Client request')).toHaveValue('We need a booking app for our salon');
  });
});

test.describe('Finding filters', () => {
  test('a zero-count filter explains itself and offers a way back to All', async ({ page }) => {
    await page.goto('/');
    await page
      .getByLabel('Client request')
      .fill('3-page website with a contact form, but no login or payments needed; blog is not needed');
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Findings/ }).click();

    const unclear = page.getByRole('button', { name: /^Unclear \(0\)$/ });
    await expect(unclear).toHaveAttribute('data-empty', 'true');
    await unclear.click();
    await expect(unclear).toHaveAttribute('aria-pressed', 'true');
    await expect(unclear).toBeFocused();
    await expect(page.getByText('No unclear findings in this review.')).toBeVisible();

    await page.getByRole('button', { name: 'Show all findings' }).click();
    await expect(page.getByRole('button', { name: /^All \(/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('No unclear findings in this review.')).toHaveCount(0);
  });

  test('rapid filter switching keeps the draft and the selected filter', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByLabel('Deliverable', { exact: true }).fill('Website (5 core pages)');
    await page.getByRole('tab', { name: /Findings/ }).click();
    const filters = page.getByRole('group', { name: 'Filter findings by status' });
    for (const name of [/^Confirmed/, /^Unclear/, /^Missing/, /^All/, /^Unclear/]) {
      await filters.getByRole('button', { name }).click();
    }
    await expect(filters.getByRole('button', { name: /^Unclear/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: /Brief and checklist/ }).click();
    await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue('Website (5 core pages)');
  });
});
