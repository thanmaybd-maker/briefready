import { expect, test, type Page } from './fixtures';

const POTTERY_REQUEST =
  'Build a website for our pottery studio. Include a workshop calendar. No online payments. Maybe add a shop later. Launch by 12 March. Our flyer says 19 March for launch.';

async function review(page: Page, text: string) {
  await page.getByLabel('Client request').fill(text);
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
}

/** Longest active animation duration on the page, in ms (CSS animations, transitions and WAAPI). */
function longestAnimationMs(page: Page) {
  return page.evaluate(() =>
    document
      .getAnimations()
      .map((a) => Number(a.effect?.getComputedTiming().duration ?? 0))
      .reduce((max, d) => Math.max(max, Number.isFinite(d) ? d : 0), 0),
  );
}

test.describe('Motion layer', () => {
  test('copy confirmation appears only after the clipboard write succeeds, then returns', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await review(page, POTTERY_REQUEST);

    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    const copy = page.getByRole('button', { name: 'Copy brief' });
    await expect(copy.locator('.btn-swap')).toHaveAttribute('data-done', 'false');
    await copy.click();
    await expect(copy.locator('.btn-swap')).toHaveAttribute('data-done', 'true');
    // Accessible name stays stable while the check shows
    await expect(page.getByRole('button', { name: 'Copy brief' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Website');
    await expect(copy.locator('.btn-swap')).toHaveAttribute('data-done', 'false', { timeout: 3000 });
  });

  test('copy confirmation never shows when the clipboard is denied', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    await page.goto('/');
    await review(page, POTTERY_REQUEST);

    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    const copy = page.getByRole('button', { name: 'Copy brief' });
    await copy.click();
    await expect(page.locator('#manual-copy-textarea')).toBeVisible();
    await expect(copy.locator('.btn-swap')).toHaveAttribute('data-done', 'false');
  });

  test('tab panels record the direction of travel', async ({ page }) => {
    await page.goto('/');
    await review(page, POTTERY_REQUEST);

    await page.getByRole('tab', { name: /Findings/ }).click();
    await expect(page.locator('#panel-findings')).toHaveAttribute('data-enter', 'next');
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.locator('#panel-brief')).toHaveAttribute('data-enter', 'prev');
  });

  test('decision rows inside Review details stagger in on a new review but not after a confirm', async ({ page }) => {
    await page.goto('/');
    await review(page, POTTERY_REQUEST);
    await page.locator('#review-details > summary').click();
    await expect(page.locator('.decision-list')).toHaveClass(/decision-list--enter/);

    await page.locator('.decision-list').evaluate((el) => el.setAttribute('data-mark', 'same-node'));
    await page.getByRole('tab', { name: /Findings/ }).click();
    await page.getByRole('button', { name: 'Confirm' }).first().click();
    // Same DOM node: the list was not remounted, so the stagger does not replay
    await expect(page.locator('.decision-list')).toHaveAttribute('data-mark', 'same-node');
  });

  test('ledger trace starts an ink sweep on the selected quote', async ({ page }, testInfo) => {
    await page.goto('/');
    await review(page, POTTERY_REQUEST);
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'View original' }).click();
    }
    await page.locator('#proof-ledger [role="button"]', { hasText: '19 March' }).first().click();
    const name = await page
      .locator('.quote-btn:focus .quote-mark--active, #selected-ledger-span .quote-mark--active')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(name).toBe('ink-sweep');
  });

  test('blank submit shakes the composer and keeps focus there', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.getByLabel('Client request')).toBeFocused();
    const running = await page
      .getByLabel('Client request')
      .evaluate((el) => el.getAnimations().length);
    expect(running).toBeGreaterThan(0);
  });

  test('question reorder still moves the question (with or without view transitions)', async ({ page }) => {
    await page.goto('/');
    await review(page, POTTERY_REQUEST);
    await page.getByRole('tab', { name: /Client questions/ }).click();
    const rows = page.locator('.question-row strong');
    const first = await rows.nth(0).textContent();
    const second = await rows.nth(1).textContent();
    await page.getByRole('button', { name: `Move "${second}" question up` }).click();
    await expect(rows.nth(0)).toHaveText(second ?? '');
    await expect(rows.nth(1)).toHaveText(first ?? '');
  });

  test('link preview and favicon are served', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://thanmaybd-maker.github.io/briefready/og.png',
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    expect((await request.get('/og.png')).status()).toBe(200);
    expect((await request.get('/favicon.svg')).status()).toBe(200);
  });
});

test.describe('Motion layer with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no animation runs longer than 1ms anywhere in the journey', async ({ page, context }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByRole('button', { name: 'Review request' }).click(); // blank submit: no shake
    expect(await longestAnimationMs(page)).toBeLessThanOrEqual(1);

    await review(page, POTTERY_REQUEST);
    expect(await longestAnimationMs(page)).toBeLessThanOrEqual(1);

    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'View original' }).click();
    }
    await page.locator('#proof-ledger [role="button"]', { hasText: '19 March' }).first().click();
    expect(await longestAnimationMs(page)).toBeLessThanOrEqual(1);

    await page.getByRole('tab', { name: /Client questions/ }).click();
    const rows = page.locator('.question-row strong');
    const second = await rows.nth(1).textContent();
    await page.getByRole('button', { name: `Move "${second}" question up` }).click();
    await expect(rows.nth(0)).toHaveText(second ?? '');
    expect(await longestAnimationMs(page)).toBeLessThanOrEqual(1);

    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    expect(await longestAnimationMs(page)).toBeLessThanOrEqual(1);
  });
});
