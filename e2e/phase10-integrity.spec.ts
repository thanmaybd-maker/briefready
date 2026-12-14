import { expect, test } from './fixtures';

const REPLY_REQUEST = [
  'Build a bakery website with Menu, Contact form, and Blog.',
  'Loyalty card later in phase 2.',
  'No user login.',
  'Budget is ₹40,000.',
].join(' ');

test.describe('Phase 10C — Browser End-to-End Causality, Undo, Reload & Print Integrity', () => {
  test('post-reply BriefPage hides superseded/Later/removed items, What changed preserves request text, post-reply edit survives reload, and UNDO_REPLY restores clean state', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Full desktop workspace flow');
    await page.goto('/');

    await page.getByLabel('Client request').fill(REPLY_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Verify Later item (Loyalty card) is NOT in Launch items of Core features on BriefPage
    const featuresLaunchItems = page
      .locator('.bp-row', { has: page.locator('.bp-row__label', { hasText: 'Core features' }) })
      .locator('.bp-row__items');
    await expect(featuresLaunchItems).not.toContainText(/loyalty card/i);

    // Merge a client reply updating Budget ₹40,000 -> ₹50,000 and dropping Blog (from Step 3 Ask client)
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Client['’]s reply/i).fill('Budget is ₹50,000. Drop the blog.');
    await page.getByRole('button', { name: 'Check reply', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Review changes from Reply 1/i })).toBeVisible();
    await page.getByRole('button', { name: /Apply/i }).click();
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Budget shows ₹50,000 only (no stale ₹40,000), and Blog is removed from Launch
    const budgetRow = page.locator('.bp-row', { has: page.locator('.bp-row__label', { hasText: 'Budget' }) });
    await expect(budgetRow).toContainText('₹50,000');
    await expect(budgetRow).not.toContainText('₹40,000');
    await expect(featuresLaunchItems).not.toContainText(/\bblog\b/i);

    // Step 2: What changed Original request must equal verbatim request with no corrupted reply-1 slices
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    const origQuote = page.locator('section:has(#orig-heading) blockquote');
    await expect(origQuote).toHaveText(REPLY_REQUEST);

    // Back to Brief -> verify UNDO_REPLY via toast button cleanly restores pre-reply state, then re-apply for reload test
    await page.getByRole('button', { name: 'Back to brief', exact: true }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(budgetRow).toContainText('₹40,000');
    await expect(budgetRow).not.toContainText('₹50,000');

    // Re-apply Reply 1 -> make a post-reply manual edit -> reload page -> verify BOTH reply and edit survive!
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Client['’]s reply/i).fill('Budget is ₹50,000. Drop the blog.');
    await page.getByRole('button', { name: 'Check reply', exact: true }).click();
    await page.getByRole('button', { name: /Apply/i }).click();
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    const expandPlatform = page.locator('#open-edit-platform');
    if (await expandPlatform.isVisible()) {
      await expandPlatform.click();
    }
    await page.getByLabel('Platform or technology', { exact: true }).fill('Astro static build');
    await page.waitForTimeout(150);

    await page.reload();
    // Wait for restored editor workspace
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();
    await expect(page.getByLabel('Platform or technology', { exact: true })).toHaveValue('Astro static build');
    await expect(page.getByRole('button', { name: 'Reply 1', exact: true })).toBeVisible();
    await expect(page.getByLabel('Budget', { exact: true })).toHaveValue('₹50,000');
  });

  test('@media print renders non-blank pages on landing screen, standalone #client= link, and active reviewed brief', async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop print media verification');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    // 1. Landing screen in print mode must NOT hide #main-workspace (no blank white page)
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#main-workspace')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Turn a client request into a brief/i })).toBeVisible();
    await page.emulateMedia({ media: 'screen' });

    // 2. Active reviewed brief in print mode: beforeprint mounts .print-sheet and hides #main-workspace cleanly
    await page.getByLabel('Client request').fill(REPLY_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-sheet')).toBeVisible();
    await expect(page.locator('.print-sheet')).toContainText('Confirmed Launch Scope');
    await expect(page.locator('#main-workspace')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // 3. Standalone client link in print mode must stay visible (non-blank!)
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    await page.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copied link', exact: true })).toBeVisible();
    const clientUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(clientUrl).toContain('#live=');

    const clientPage = await context.newPage();
    await clientPage.goto(clientUrl);
    await expect(clientPage.locator('.client-check')).toBeVisible();
    await clientPage.emulateMedia({ media: 'print' });
    await expect(clientPage.locator('#main-workspace')).toBeVisible();
    await expect(clientPage.locator('.client-check')).toBeVisible();
    await clientPage.close();
  });

  test('ChecklistPanel keeps a field-* textarea mounted while clearing and retyping mid-edit', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop checklist editing');
    await page.goto('/');

    await page.getByLabel('Client request').fill('Build a bakery website.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.locator('#open-edit-features').click();
    await page.getByLabel('Core features', { exact: true }).fill('Custom cake builder');

    await page.getByRole('tab', { name: /Checklist/i }).click();
    const rowInput = page.locator('textarea.checklist-row__input').filter({ hasText: 'Custom cake builder' }).or(
      page.locator('textarea.checklist-row__input[aria-label*="Custom cake builder"]'),
    );
    await expect(rowInput).toBeVisible();
    const inputId = await rowInput.getAttribute('id');
    expect(inputId).toBeTruthy();

    await rowInput.click();
    await rowInput.fill('');
    // Row must remain mounted while focused & empty
    const sameInput = page.locator(`#${inputId}`);
    await expect(sameInput).toBeVisible();
    await sameInput.fill('Birthday cake configurator');
    await expect(sameInput).toHaveValue('Birthday cake configurator');
  });

  test('Dense multi-page PDF print exports cleanly with zero overflow clipping, and intro handles webglcontextlost gracefully', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop PDF & WebGL checks');
    const denseReq = [
      'Deliverable: Full custom bakery ecommerce storefront with admin dashboard and rider app.',
      'Pages: Home, Menu, Shop, Product detail, Cake configurator, Subscriptions, About, Testimonials, Blog, FAQ, Careers, Contact.',
      'Features: Online ordering, UPI checkout, WhatsApp status alerts, live order tracking, GST invoicing, coupon codes, gift cards.',
      'Integrations: Razorpay, Shiprocket, Zoho Books, Google Analytics.',
      'Phase 2 later: native iOS app and loyalty wallet.',
      'Exclusions: No user login; no forums.',
      'Content: Client writes copy in English and Hindi.',
      'Assets: Photos and logo supplied on Google Drive.',
      'Hosting: Client owns Cloudflare domain.',
      'Deadline: Launch 28 Feb 2027.',
      'Budget: ₹85,000 + 18% GST.',
      'Acceptance: Fast mobile load under 2 seconds.',
    ].join('\n');

    await page.goto('/');
    await page.getByLabel('Client request').fill(denseReq);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    const printMetrics = await page.evaluate(() => {
      const sheet = document.querySelector('.print-sheet') as HTMLElement | null;
      const grid = document.querySelector('.print-sheet__grid') as HTMLElement | null;
      return {
        sheetVisible: Boolean(sheet && getComputedStyle(sheet).display !== 'none'),
        gridOverflow: grid ? getComputedStyle(grid).overflow : '',
        scrollHeight: sheet ? sheet.scrollHeight : 0,
      };
    });
    expect(printMetrics.sheetVisible).toBe(true);
    expect(printMetrics.gridOverflow).not.toBe('hidden');
    expect(printMetrics.scrollHeight).toBeGreaterThan(200);
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    expect(pdf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(5000);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // Synthetic webglcontextlost + webglcontextrestored on the 3D tour canvas
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/?intro=1');
    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    const prevented = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return false;
      const lost = new Event('webglcontextlost', { cancelable: true });
      c.dispatchEvent(lost);
      c.dispatchEvent(new Event('webglcontextrestored'));
      return lost.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /Turn a client request into a brief/i })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
