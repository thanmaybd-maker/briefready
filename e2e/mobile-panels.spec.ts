import { expect, test } from './fixtures';

test.describe('Phone overlays', () => {
  test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

  test('AI status dismisses on page scroll, outside tap, focus change and Escape', async ({ page }) => {
    await page.setViewportSize({ width: 418, height: 768 });
    await page.goto('/');
    const trigger = page.locator('.ai-status__summary');
    const panel = page.getByRole('group', { name: 'AI readiness' });
    await trigger.tap();
    await expect(panel).toBeVisible();
    await page.evaluate(() => window.scrollBy(0, 240));
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await trigger.tap();
    await page.touchscreen.tap(410, 120);
    await expect(panel).toBeHidden();
    await trigger.tap();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await page.getByLabel('Client request', { exact: true }).focus();
    await expect(panel).toBeHidden();
  });

  test('reading the provider list on a short screen keeps the panel open and Close reachable', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    const trigger = page.locator('.ai-status__summary');
    await trigger.tap();
    const panel = page.locator('.ai-status__panel');
    // The single checking row expands into five provider rows when the check completes.
    await expect(panel.getByText('OpenRouter', { exact: true })).toBeVisible();
    await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(panel.getByRole('button', { name: 'Run device check' })).toBeInViewport();
    const close = panel.getByRole('button', { name: 'Close AI status' });
    await expect(close).toBeInViewport();
    await close.tap();
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('at 150% text size editor tabs and field actions do not cover their labels', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto('/');
    await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
    await page.getByLabel('Client request', { exact: true }).fill('Build a website with a contact form. Budget ₹25,000.');
    await page.getByRole('checkbox', { name: 'Cloud refinement', exact: true }).first().uncheck();
    await page.getByRole('button', { name: 'Review request' }).tap();
    await page.getByRole('button', { name: 'Open full editor' }).tap();
    await expect(page.locator('.results-tab')).toHaveCount(4);
    expect(await page.locator('.results-tab').evaluateAll(tabs =>
      tabs.every(tab => tab.scrollWidth <= tab.clientWidth + 1))).toBe(true);
    await expect(page.locator('.brief-field__actions').first()).toBeVisible();
    expect(await page.locator('.brief-field__head').evaluateAll(fields => fields.every(field => {
      const label = field.querySelector('label')?.getBoundingClientRect();
      const actions = field.querySelector('.brief-field__actions')?.getBoundingClientRect();
      return !label || !actions || label.right <= actions.left || label.bottom <= actions.top;
    }))).toBe(true);
  });

  test('each sharing menu fits the phone even when channel buttons wrap', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Client request', { exact: true }).fill('Build a website for a local bakery.');
    await page.getByRole('checkbox', { name: 'Cloud refinement', exact: true }).first().uncheck();
    await page.getByRole('button', { name: 'Review request' }).tap();
    await page.getByRole('button', { name: 'Ask client', exact: true }).tap();
    const desk = page.locator('.share-desk');
    for (const width of [320, 360, 375, 418, 844]) {
      await page.setViewportSize({ width, height: width > 500 ? 390 : 768 });
      for (const name of ['WhatsApp', 'Gmail', 'Email']) {
        await desk.getByRole('button', { name, exact: true }).tap();
        const menu = desk.getByRole('menu');
        await expect(menu.getByRole('menuitem')).toHaveCount(2);
        const bounds = await menu.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
    }
  });
});
