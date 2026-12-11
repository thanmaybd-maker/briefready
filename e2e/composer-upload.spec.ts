import { expect, test } from './fixtures';

test.describe('Optional B14 — WhatsApp _chat.txt file import in Composer', () => {
  test('imports a WhatsApp chat export .txt file and extracts scoping decisions cleanly on desktop & mobile', async ({
    page,
  }) => {
    await page.goto('/');

    const chatText = [
      '[12/12/26, 9:41 am] Priya: Hi! We need a 4-page website for our Coorg homestay.',
      '[12/12/26, 9:42 am] Priya: Include room gallery photos and a WhatsApp chat button. No online payments.',
      '[12/12/26, 9:43 am] Priya: Launch by 25 January.',
    ].join('\n');

    await expect(page.getByRole('button', { name: 'Import .txt chat' })).toBeVisible();
    await page.getByLabel(/Import text chat file/i).setInputFiles({
      name: '_chat.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(chatText, 'utf8'),
    });

    await expect(page.getByLabel('Client request')).toHaveValue(chatText);
    await expect(page.getByText('Loaded _chat.txt')).toBeVisible();

    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.locator('.brief-page')).toContainText('4 pages');
    await expect(page.locator('.brief-page')).toContainText('Online payments');

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
  });
});
