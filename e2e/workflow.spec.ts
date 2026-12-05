import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const POTTERY_REQUEST =
  'Build a website for our pottery studio. Include a workshop calendar. No online payments. Maybe add a shop later. Launch by 12 March. Our flyer says 19 March for launch.';

const PHOTOGRAPHER_REQUEST = 'Build a portfolio website for a photographer.';

const CLINIC_REQUEST =
  'Need a 4-page website for our dental clinic: Home, Treatments, Doctors, Contact. Add online appointment booking and a contact form. No online payments. Budget: ₹35,000. Copy due 10 Jan, launch 25 Jan.';

test.describe('BriefReady end-to-end judge workflow', () => {
  test('1. canonical sample -> edit brief -> copy -> clipboard contains edit while ledger keeps original', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByRole('button', { name: 'One-line request' }).click();
    await expect(
      page.getByRole('heading', { name: /Review: 1 of 12 decisions settled/i }),
    ).toBeVisible();

    const deliverableBox = page.getByLabel('Deliverable', { exact: true });
    await deliverableBox.fill('Website (5 core pages)');

    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Deliverable: Website (5 core pages)');
    expect(clip).toContain('Deadline: To be confirmed');

    const ledgerText = await page.locator('#proof-ledger .proof-text').textContent();
    expect(ledgerText).toBe('Build a modern website quickly');
  });

  test('2. unseen pottery rehearsal: exclusions, dual-span conflict, checklist edit, reload, reset, and .md download', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const consoleErrors: string[] = [];
    const externalRequests: string[] = [];
    const interactionRequests: string[] = [];
    let trackInteraction = false;
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(e.message));
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:4173/')) externalRequests.push(r.url());
      if (trackInteraction && r.resourceType() !== 'font') {
        interactionRequests.push(`${r.resourceType()}:${r.url()}`);
      }
    });

    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    trackInteraction = true;

    const composer = page.getByLabel('Client request');
    await composer.fill(POTTERY_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();

    await expect(
      page.getByRole('heading', { name: /Review:/i }),
    ).toBeVisible();

    // Payments under exclusions, shop not in confirmed scope
    const checklistSection = page.locator('#checklist-section');
    await expect(checklistSection.getByText('Not included')).toBeVisible();
    await expect(
      checklistSection.locator('input[value*="Online payments"]'),
    ).toBeVisible();
    await expect(
      checklistSection.locator('input[value*="Online store"]'),
    ).toHaveCount(0);

    // Select deadline finding and verify BOTH conflicting spans highlight
    const deadlineGroup = page.locator('#decision-deadline');
    await deadlineGroup.locator('.quote-pill-btn').first().click();
    const activeMarks = page.locator('#proof-ledger .quote-mark--active');
    await expect(activeMarks).toHaveCount(2);
    const activeTexts = await activeMarks.allTextContents();
    expect(activeTexts).toEqual(['12 March', '19 March']);

    // Deadline stays open, budget missing
    expect(await page.getByLabel('Deadline', { exact: true }).inputValue()).toBe('');
    await expect(page.locator('#decision-budget')).toContainText('Missing');

    // Edit calendar item in checklist and verify clipboard
    const calendarInput = checklistSection.locator('input[value*="Workshop calendar"]');
    await calendarInput.fill('Workshop calendar with Saturday classes');
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clipAfterChecklist = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipAfterChecklist).toContain('Workshop calendar with Saturday classes');
    expect(await page.locator('#proof-ledger .proof-text').textContent()).toBe(POTTERY_REQUEST);

    // Reload restores edited draft from sessionStorage
    trackInteraction = false;
    await page.reload();
    await expect(
      page.locator('#checklist-section input[value="Workshop calendar with Saturday classes"]'),
    ).toBeVisible();

    // Edit brief field -> Edited by you -> Reset restores generated value
    const deliverableField = page.getByLabel('Deliverable', { exact: true });
    await deliverableField.fill('Custom studio website');
    await expect(page.locator('#brief-section').getByText('Edited by you')).toBeVisible();
    await page.locator('#brief-section').getByRole('button', { name: 'Reset' }).click();
    expect(await deliverableField.inputValue()).toBe('Website');

    // Download Markdown and verify contents
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    const mdContent = readFileSync(dlPath!, 'utf8');
    expect(mdContent).toContain('Workshop calendar with Saturday classes');
    expect(mdContent).toContain('To be confirmed');

    // Save screenshots per project for visual inspection
    await page.screenshot({
      path: `C:/Users/skc/.gemini/antigravity/brain/e558f14e-90d3-4a95-bc8d-8e069ca4ee7b/scratch/e2e-${testInfo.project.name}.png`,
      fullPage: false,
    });

    expect(consoleErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(interactionRequests).toEqual([]);
  });

  test('3. clipboard denied shows focused manual-copy textarea holding exact edited brief', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
        },
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'One-line request' }).click();
    await page.getByLabel('Deliverable', { exact: true }).fill('Edited studio site');
    await page.getByRole('button', { name: 'Copy brief' }).click();

    await expect(page.getByText('Brief copied')).toHaveCount(0);
    const manualBox = page.locator('#manual-copy-textarea');
    await expect(manualBox).toBeVisible();
    await expect(manualBox).toBeFocused();
    expect(await manualBox.inputValue()).toContain('Deliverable: Edited studio site');
  });

  test('4. stale detection + Clear + second client request contains zero leakage from first', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    const composer = page.getByLabel('Client request');
    await composer.fill(POTTERY_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page
      .locator('#checklist-section input[value*="Workshop calendar"]')
      .fill('Workshop calendar with Saturday classes');

    // Editing composer marks result stale and disables copy
    await composer.fill(`${POTTERY_REQUEST} Also add a gallery.`);
    await expect(page.getByText(/request changed since this review/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toBeDisabled();

    // Clear with 1-step confirm -> second request
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, clear all' }).click();
    expect(await composer.inputValue()).toBe('');

    await composer.fill(PHOTOGRAPHER_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Portfolio website');
    expect(clip).not.toMatch(/pottery|Saturday|12 March|19 March/i);
  });

  test('5. blank submit, unrecognised text, keyboard focus, 44px hit boxes, max 7 questions, zero overflow', async ({
    page,
  }) => {
    await page.goto('/');

    // Blank submit keeps focus in composer and shows alert
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.getByRole('alert')).toContainText('Paste a client request');
    await expect(page.getByLabel('Client request')).toBeFocused();

    // Unrecognised request
    const composer = page.getByLabel('Client request');
    await composer.fill('Hello, hope you are having a great Friday!');
    await composer.press('Control+Enter');
    await expect(page.getByText(/did not recognise project details/i)).toBeVisible();
    await expect(page.locator('#readiness-heading')).toBeFocused();

    // Canonical request -> check max 7 questions, 44px buttons, zero horizontal overflow
    await page.getByLabel('Sample request').selectOption('canonical');
    const questionRows = page.locator('#questions-section .question-row');
    expect(await questionRows.count()).toBeLessThanOrEqual(7);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    const smallButtons = await page.evaluate(() => {
      const bad: string[] = [];
      for (const btn of document.querySelectorAll('button')) {
        const style = window.getComputedStyle(btn);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const r = btn.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) {
          bad.push(`${btn.textContent?.trim() || btn.getAttribute('aria-label')}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
      return bad;
    });
    expect(smallButtons).toEqual([]);
  });

  test('6. unseen clinic request with milestone split, budget, exclusions, and edit-to-copy', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const consoleErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(e.message));

    await page.goto('/');
    await page.getByLabel('Client request').fill(CLINIC_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();

    await expect(page.getByRole('heading', { name: /Review:/i })).toBeVisible();

    // Confirmed deliverables, pages, features, exclusions, budget, and launch milestone
    expect(await page.getByLabel('Deliverable', { exact: true }).inputValue()).toContain('Website');
    expect(await page.getByLabel('Pages or screens', { exact: true }).inputValue()).toContain('4 pages');
    const featuresVal = await page.getByLabel('Core features', { exact: true }).inputValue();
    expect(featuresVal).toContain('Contact form');
    expect(featuresVal).toContain('Booking and appointments');
    expect(await page.getByLabel('Budget', { exact: true }).inputValue()).toContain('₹35,000');

    // Launch 25 Jan is confirmed without colliding with copy due 10 Jan
    const deadlineVal = await page.getByLabel('Deadline', { exact: true }).inputValue();
    expect(deadlineVal).toContain('25 Jan');
    expect(deadlineVal).not.toContain('10 Jan');

    // Online payments under Not included
    const checklistSection = page.locator('#checklist-section');
    await expect(checklistSection.getByText('Not included')).toBeVisible();
    await expect(checklistSection.locator('input[value*="Online payments"]')).toBeVisible();

    // Edit budget and copy to clipboard while ProofLedger stays untouched
    await page.getByLabel('Budget', { exact: true }).fill('₹35,000 fixed (50% advance)');
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Budget: ₹35,000 fixed (50% advance)');
    expect(await page.locator('#proof-ledger .proof-text').textContent()).toBe(CLINIC_REQUEST);
    expect(consoleErrors).toEqual([]);
  });
});
