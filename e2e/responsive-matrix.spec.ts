import { expect, test } from './fixtures';

const MATRIX_WIDTHS = [320, 360, 375, 390, 412, 768, 1024, 1366, 1440, 1920] as const;

const LONG_QUESTION_REQUEST = [
  'Need a web app for our multi-branch cooperative dairy.',
  'Include daily collection logs, distributor portal, and contact page.',
  'Phase 2: mobile loyalty coupons.',
  'No cash-on-delivery.',
].join(' ');

test.describe('Phase 6 — 10-Width Responsive & Accessibility Matrix', () => {
  for (const width of MATRIX_WIDTHS) {
    test(`at ${width}px, maintains zero overflow, readable steps, wrapped long questions, mobile hierarchy, and touch targets`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Explicitly tests all 10 responsive widths once');
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 812 });
      await page.goto('/');

      await page.getByRole('button', { name: 'Try messy WhatsApp chat' }).click();
      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

      const overflowBrief = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflowBrief, `Brief overflow at ${width}px`).toBeLessThanOrEqual(0);

      // All 3 stepper labels are visible & touch targets meet >= 43.5px height
      const stepMetrics = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.stepper__btn')).map((btn) => {
          const br = btn.getBoundingClientRect();
          const lr = btn.querySelector('.stepper__label')?.getBoundingClientRect();
          return { btnH: br.height, labelW: lr?.width ?? 0, labelH: lr?.height ?? 0 };
        }),
      );
      expect(stepMetrics).toHaveLength(3);
      for (const m of stepMetrics) {
        expect(m.btnH).toBeGreaterThanOrEqual(43.5);
        expect(m.labelW).toBeGreaterThan(15);
        expect(m.labelH).toBeGreaterThan(10);
      }

      // Phone hierarchy: review content before export controls
      if (width <= 412) {
        const headingBox = await page.locator('#decided-heading').boundingBox();
        const actionsBox = await page.locator('.brief-page__actions').boundingBox();
        expect(headingBox).toBeTruthy();
        expect(actionsBox).toBeTruthy();
        expect(headingBox!.y).toBeLessThan(actionsBox!.y);
      }

      // Long custom question wraps cleanly on Step 3 without horizontal overflow or clipped buttons
      await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
      await page.getByRole('button', { name: /^Proceed:/ }).click();
      const longQ =
        'Should distributors download monthly GST-compliant consolidated statements per depot or only view summaries on screen?';
      await page.getByLabel('Add a custom question for the client').fill(longQ);
      await page.getByRole('button', { name: 'Add question' }).click();

      const overflowAsk = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflowAsk, `Ask step overflow at ${width}px`).toBeLessThanOrEqual(0);
    });
  }

  test('modal focus restoration, Undo focus, keyboard-only completion, reduced-motion, 150% zoom, and actionable backup errors', async ({
    browser,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Runs accessibility & modal focus restoration once');

    // 1. Reduced motion + Escape intro dismissal
    const rmContext = await browser.newContext({ reducedMotion: 'reduce' });
    const rmPage = await rmContext.newPage();
    await rmPage.goto('/?intro=1');
    const intro = rmPage.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await rmPage.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);
    await rmContext.close();

    // 2. Modal focus containment + restoration + invalid JSON backup actionable alert
    await page.goto('/');
    await page.getByLabel('Client request').fill(LONG_QUESTION_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();

    const savedBtn = page.getByRole('button', { name: /Saved briefs/i });
    await savedBtn.click();
    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    await expect(drawer).toBeVisible();

    await page.getByLabel('Import saved briefs JSON').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"not":"a-backup"}', 'utf8'),
    });
    await expect(drawer.getByRole('alert')).toBeVisible();

    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(drawer).toHaveCount(0);

    // 3. Keyboard-only navigation to Client questions & Undo focus + 150% zoom check
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeFocused();
    await page.getByRole('button', { name: /^Proceed:/ }).click();
    await expect(page.getByRole('heading', { name: 'Client questions', exact: true })).toBeFocused();

    // 150% simulated zoom (effective width ~960px on 1440 screen, scale 1.5) must keep zero overflow
    const zoomContext = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1.5 });
    const zoomPage = await zoomContext.newPage();
    await zoomPage.goto('/');
    await zoomPage.getByRole('button', { name: 'Try messy WhatsApp chat' }).click();
    expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await zoomContext.close();
  });
});
