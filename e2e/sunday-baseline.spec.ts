import { expect, test } from './fixtures';

const WIDTHS = [320, 375, 390, 768, 1440] as const;

test.describe('Sunday Audit Baseline — Responsive FTUX, Resilience & Keyboard Flow', () => {
  for (const width of WIDTHS) {
    test(`at ${width}px, opening WhatsApp example demonstrates Launch/Later/Exclusions/Conflict, readable steps, and review-before-exports on mobile`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Explicitly tests all 5 responsive widths once');

      await page.setViewportSize({ width, height: width === 1440 ? 900 : 812 });
      await page.goto('/');

      await page.getByRole('button', { name: 'Try messy WhatsApp chat' }).click();
      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

      // Demonstrates all 4 pillars: Launch scope, Later (phase 2), Exclusions (Out of scope), and Implied Conflict.
      await expect(page.locator('#decided-heading')).toBeVisible();
      await expect(page.locator('.brief-page')).toContainText('Later (phase 2)');
      await expect(page.locator('.brief-page')).toContainText('Out of scope');
      await expect(page.locator('#conflicts-heading')).toBeVisible();

      // Zero horizontal overflow across 320, 375, 390, 768, 1440
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `Horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);

      // All 3 step labels must be visibly readable (never visually hidden at 1px on mobile)
      const stepMetrics = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.stepper__btn')).map((btn) => {
          const label = btn.querySelector('.stepper__label');
          const br = btn.getBoundingClientRect();
          const lr = label?.getBoundingClientRect();
          return {
            text: label?.textContent?.trim() ?? '',
            btnW: br.width,
            btnH: br.height,
            labelW: lr?.width ?? 0,
            labelH: lr?.height ?? 0,
          };
        }),
      );
      expect(stepMetrics).toHaveLength(3);
      for (const m of stepMetrics) {
        expect(m.btnH, `Step button ${m.text} height at ${width}px`).toBeGreaterThanOrEqual(43.5);
        expect(m.labelW, `Step label ${m.text} width at ${width}px`).toBeGreaterThan(15);
        expect(m.labelH, `Step label ${m.text} height at ${width}px`).toBeGreaterThan(10);
      }

      // On mobile widths, review content must appear before export controls
      if (width < 768) {
        const headingBox = await page.locator('#decided-heading').boundingBox();
        const actionsBox = await page.locator('.brief-page__actions').boundingBox();
        expect(headingBox).toBeTruthy();
        expect(actionsBox).toBeTruthy();
        expect(headingBox!.y).toBeLessThan(actionsBox!.y);
      }
    });
  }

  test('storage denial (QuotaExceededError) still completes review and Copy brief cleanly', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      };
    });

    await page.goto('/');
    await page.getByLabel('Client request').fill('Need a 4-page bakery website. No blog. Budget ₹35,000.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByRole('button', { name: /Copied/ })).toBeVisible();
  });

  test.describe('interrupted ONNX & WASM downloads', () => {
    test.use({
      localAi: true,
      allowedConsoleErrors: [/Failed to load resource|fetch|wasm|onnx|network/i],
    });

    test('aborted model and wasm downloads keep rules review and exports working', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.route('https://huggingface.co/**', (route) => route.abort('aborted'));
      await page.route('**/*.wasm', (route) => route.abort('aborted'));

      await page.goto('/');
      await page.getByLabel('Client request').fill('Need a 5-page clinic site. No online shop. Budget ₹40,000.');
      await page.getByRole('button', { name: 'Review request', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

      await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Finish review', exact: true }).click();
      await page.getByRole('button', { name: 'Copy brief' }).click();
      await expect(page.getByRole('button', { name: /Copied/ })).toBeVisible();
    });
  });

  test('stale delayed cloud response is discarded after switching to another client request', async ({ page }) => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let postCount = 0;

    await page.route('**/api/refine**', async (route) => {
      const req = route.request();
      if (req.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ available: true, providers: [{ name: 'gemini', state: 'ready' }] }),
        });
        return;
      }
      postCount++;
      const current = postCount;
      if (current === 1) {
        await firstGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            additions: [{ quote: 'first bakery photo', decision: 'assets', item: 'Stale Bakery Gallery Item', provider: 'gemini' }],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ additions: [] }),
      });
    });

    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a website. Client will send first bakery photo.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    const consentCheckbox = page.getByLabel('Cloud refinement');
    await expect(consentCheckbox).toBeChecked();
    await expect.poll(() => postCount).toBe(1);

    // Switch request before the first delayed cloud response resolves, turning Cloud refinement off first.
    await consentCheckbox.uncheck();
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    await page.getByLabel('Client request').fill('Build a physiotherapy clinic website. No blog. Budget ₹30,000.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Stale response from first brief never leaks into the second brief.
    await expect(consentCheckbox).not.toBeChecked();
    releaseFirst();
    await expect(page.locator('.brief-page')).toContainText('₹30,000');
    expect(postCount).toBe(1);
    await expect(page.locator('.brief-page')).not.toContainText('Stale Bakery Gallery Item');
  });

  test('keyboard-only navigation works through landing, review, and the 3-step stepper', async ({ page }) => {
    await page.goto('/');
    const input = page.getByLabel('Client request');
    await input.focus();
    await page.keyboard.type('Need a 4-page dental clinic website. No blog. Budget ₹28,000.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    const changesTab = page.locator('.stepper__btn', { hasText: 'What changed' });
    await changesTab.focus();
    await expect(changesTab).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();

    const askTab = page.locator('.stepper__btn', { hasText: 'Client questions' });
    await askTab.focus();
    await expect(askTab).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#ask-heading, h2')).toBeVisible();
  });
});
