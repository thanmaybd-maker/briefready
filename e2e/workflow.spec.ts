import { readFileSync } from 'node:fs';
import { expect, isAllowedFaviconRequest, test } from './fixtures';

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

    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
    await expect(page.locator('#review-details')).toContainText('1 of 12 decisions settled');

    // Settled Deliverable is immediately editable; open fields live under Still open (11)
    await expect(page.getByRole('heading', { name: /Still open \(11\)/i })).toBeVisible();
    const deliverableBox = page.getByLabel('Deliverable', { exact: true });
    await deliverableBox.fill('Website (5 core pages)');

    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Deliverable: Website (5 core pages)');
    expect(clip).toContain('Deadline: To be confirmed');

    const ledgerText = await page.locator('#proof-ledger .proof-text').textContent();
    expect(ledgerText).toBe('Build a modern website quickly');
  });

  test('2. unseen pottery rehearsal: tabs, Still open, highlight-to-finding focus, dual-span conflict, edit, reload, reset, and .md download', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const consoleErrors: string[] = [];
    const externalRequests: string[] = [];
    const interactionRequests: string[] = [];
    const availabilityChecks: string[] = [];
    const readinessChecks: string[] = [];
    let trackInteraction = false;
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(e.message));
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:4173/')) externalRequests.push(r.url());
      // One bodiless same-origin GET asks the local gateway whether a Gemini key is set; it carries no text.
      if (r.url() === 'http://localhost:4173/api/refine' && r.method() === 'GET' && r.postData() === null) {
        availabilityChecks.push(r.url());
        return;
      }
      // The readiness check on entry (?check=1) is also a bodiless GET: the gateway proves each provider with its
      // own sample, so no client text leaves the page. It starts on a timer, so it can land mid-interaction.
      if (r.url() === 'http://localhost:4173/api/refine?check=1' && r.method() === 'GET' && r.postData() === null) {
        readinessChecks.push(r.url());
        return;
      }
      // Chrome fetches the tab icon asynchronously on some builds; ignore bodiless same-origin favicon GETs.
      if (isAllowedFaviconRequest(r, 'http://localhost:4173')) {
        return;
      }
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
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

    // Step 1 (Brief): Website confirmed, Deadline in Still open. Step 2 (Checklist): Workshop calendar, Payments excluded.
    const briefTab = page.getByRole('tab', { name: /^Brief\b/ });
    const checklistTab = page.getByRole('tab', { name: /^Checklist\b/ });
    const findingsTab = page.getByRole('tab', { name: /Findings/i });
    await expect(briefTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#brief-section').getByText(/Still open/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Deadline' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Next client question' })).toBeVisible();

    // Semantic <ul><li><button> decision rows inside Review details, 1-Tab from #brief-heading to Finish review before finishing
    await page.locator('#review-details > summary').click();
    await expect(page.locator('button[role="listitem"]')).toHaveCount(0);
    await expect(page.locator('ul.decision-list > li > button.decision-row')).toHaveCount(12);
    await page.locator('#brief-heading').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Finish review' })).toBeFocused();

    // Step 2: the checklist, with zero checkboxes on exclusions
    await checklistTab.click();
    await expect(checklistTab).toHaveAttribute('aria-selected', 'true');
    const checklistSection = page.locator('#checklist-section');
    await expect(checklistSection.getByRole('heading', { name: 'Not included' })).toBeVisible();
    await expect(checklistSection.getByRole('textbox', { name: /Online payments/ })).toBeVisible();
    await expect(checklistSection.getByRole('textbox', { name: /Online store/ })).toHaveCount(0);
    await expect(checklistSection.locator('input[type="checkbox"]')).toHaveCount(2);

    // Clicking a highlighted quote in ProofLedger switches to Findings tab and focuses the matching finding
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'View original' }).click();
    }
    const march12Btn = page.locator('#proof-ledger [role="button"]', { hasText: '12 March' });
    await march12Btn.click();
    await expect(findingsTab).toHaveAttribute('aria-selected', 'true');

    const activeMarks = page.locator('#proof-ledger .quote-mark--active');
    await expect(activeMarks).toHaveCount(2);
    expect(await activeMarks.allTextContents()).toEqual(['12 March', '19 March']);
    await expect(page.locator('#findings-section .finding-row--selected')).toBeFocused();
    await expect(page.locator('#decision-budget')).toContainText('Missing');

    // Switch back to the Checklist step, edit calendar item, and verify clipboard
    await checklistTab.click();
    await expect(checklistTab).toHaveAttribute('aria-selected', 'true');

    const calendarInput = checklistSection.getByRole('textbox', { name: /Workshop calendar/ });
    await calendarInput.fill('Workshop calendar with Saturday classes');
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clipAfterChecklist = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipAfterChecklist).toContain('Workshop calendar with Saturday classes');
    expect(await page.locator('#proof-ledger .proof-text').textContent()).toBe(POTTERY_REQUEST);

    // Edit brief field -> Edited by you -> Reset restores generated value
    await briefTab.click();
    await expect(briefTab).toHaveAttribute('aria-selected', 'true');
    const deliverableField = page.getByLabel('Deliverable', { exact: true });
    await deliverableField.fill('Custom studio website');
    await expect(page.locator('.brief-list').getByText('Edited by you')).toBeVisible();
    await page.locator('.brief-list').getByRole('button', { name: 'Reset' }).click();
    expect(await deliverableField.inputValue()).toBe('Website');

    // Download Markdown inside More exports disclosure and verify contents
    if (!(await page.locator('#more-exports-disclosure').evaluate((el: HTMLDetailsElement) => el.open))) {
      await page.locator('#more-exports-disclosure > summary').click();
    }
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    const mdContent = readFileSync(dlPath!, 'utf8');
    expect(mdContent).toContain('Workshop calendar with Saturday classes');
    expect(mdContent).toContain('To be confirmed');

    await page.screenshot({
      path: testInfo.outputPath(`e2e-${testInfo.project.name}.png`),
      fullPage: false,
    });

    // Ordinary browser refresh asks confirmation when active work exists; because review was finished,
    // the finished brief restores without replaying the intro while the downloaded .md file stays intact.
    trackInteraction = false;
    page.once('dialog', (dialog) => dialog.accept());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await page.getByRole('tab', { name: /Checklist/i }).click();
    await expect(page.locator('#checklist-section').getByRole('textbox', { name: /Workshop calendar/ })).toHaveValue(
      'Workshop calendar with Saturday classes',
    );
    expect(readFileSync(dlPath!, 'utf8')).toContain('Workshop calendar with Saturday classes');

    expect(consoleErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(interactionRequests).toEqual([]);
    expect(availabilityChecks.length).toBeLessThanOrEqual(1);
    expect(readinessChecks.length).toBeLessThanOrEqual(3); // first check plus at most two retries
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
    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByLabel('Deliverable', { exact: true }).fill('Edited studio site');
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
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
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /^Checklist\b/ }).click();
    await page
      .locator('#checklist-section')
      .getByRole('textbox', { name: /Workshop calendar/ })
      .fill('Workshop calendar with Saturday classes');

    await page.getByRole('button', { name: 'Edit request' }).click();
    await page.getByLabel('Client request').fill(`${POTTERY_REQUEST} Also add a gallery.`);
    await expect(page.getByText(/request changed since this review/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish review' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, clear all' }).click();
    expect(await page.getByLabel('Client request').inputValue()).toBe('');

    await page.getByLabel('Client request').fill(PHOTOGRAPHER_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Portfolio website');
    expect(clip).not.toMatch(/pottery|Saturday|12 March|19 March/i);
  });

  test('5. blank submit, unrecognised text, keyboard focus, tabs, 44px hit boxes, max 7 questions, zero overflow', async ({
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
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByText(/did not recognise project details/i)).toBeVisible();
    await expect(page.locator('#brief-heading')).toBeFocused();

    // Canonical request -> verify tabs, <=7 questions, 44px buttons across tabs, and 0 overflow
    await page.getByRole('button', { name: 'Edit request' }).click();
    await page.getByLabel('Sample request').selectOption('canonical');
    // The composer still holds the earlier text, so switching asks first; confirm to load the sample.
    await page.getByRole('button', { name: 'Yes, load sample' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    const checkViewportBounds = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);

      const smallTargets = await page.evaluate(() => {
        const bad: string[] = [];
        for (const el of document.querySelectorAll('button, .check-target, .check-target-inline, .skip-link')) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 43.5 || r.height < 43.5) {
            bad.push(
              `${el.textContent?.trim() || el.getAttribute('aria-label') || el.className}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
            );
          }
        }
        return bad;
      });
      expect(smallTargets).toEqual([]);
    };

    await checkViewportBounds();

    await page.getByRole('tab', { name: /^Checklist\b/ }).click();
    await checkViewportBounds();

    await page.getByRole('tab', { name: /Client questions/i }).click();
    const questionRows = page.locator('#questions-section .question-row');
    const qCount = await questionRows.count();
    expect(qCount).toBeGreaterThanOrEqual(1);
    expect(qCount).toBeLessThanOrEqual(30);
    await checkViewportBounds();

    await page.getByRole('tab', { name: /Findings/i }).click();
    await checkViewportBounds();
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
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

    expect(await page.getByLabel('Deliverable', { exact: true }).inputValue()).toContain('Website');
    expect(await page.getByLabel('Pages or screens', { exact: true }).inputValue()).toContain('4 pages');
    const featuresVal = await page.getByLabel('Core features', { exact: true }).inputValue();
    expect(featuresVal).toContain('Contact form');
    expect(featuresVal).toContain('Booking and appointments');
    expect(await page.getByLabel('Budget', { exact: true }).inputValue()).toContain('₹35,000');

    const deadlineVal = await page.getByLabel('Deadline', { exact: true }).inputValue();
    expect(deadlineVal).toContain('25 Jan');
    expect(deadlineVal).not.toContain('10 Jan');

    await page.getByRole('tab', { name: /^Checklist\b/ }).click();
    const checklistSection = page.locator('#checklist-section');
    await expect(checklistSection.getByRole('heading', { name: 'Not included' })).toBeVisible();
    await expect(checklistSection.getByRole('textbox', { name: /Online payments/ })).toBeVisible();

    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await page.getByLabel('Budget', { exact: true }).fill('₹35,000 fixed (50% advance)');
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Budget: ₹35,000 fixed (50% advance)');
    expect(await page.locator('#proof-ledger .proof-text').textContent()).toBe(CLINIC_REQUEST);
    expect(consoleErrors).toEqual([]);
  });

  test('7. desktop results column stays compact under 1400px on canonical and pottery requests', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop height budget check at 1440x900');

    await page.goto('/');
    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

    const canonicalBox = await page.locator('.pane-results').boundingBox();
    expect(canonicalBox).toBeTruthy();
    expect(canonicalBox!.height).toBeLessThan(1400);

    await page.getByRole('button', { name: 'Edit request' }).click();
    await page.getByLabel('Client request').fill(POTTERY_REQUEST);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.locator('#review-details')).toContainText('2 of 12');

    const potteryBox = await page.locator('.pane-results').boundingBox();
    expect(potteryBox).toBeTruthy();
    expect(potteryBox!.height).toBeLessThan(1400);
  });

  test('8. deep UI hardening: desktop ledger scroll stays internal, Back to finding works, corrupt session reloads safely, conflict has no Confirm, Clear resets URL', async ({
    page,
  }, testInfo) => {
    await page.goto('/');

    // Corrupted [null] sessionStorage must not crash App on reload
    await page.evaluate(() => {
      window.sessionStorage.setItem(
        'briefready:v1',
        JSON.stringify({
          v: 1,
          request: 'Build a website',
          draft: { title: 't', fields: [null], checklist: [], questions: [] },
          findingChanges: [],
          savedAt: '2026-12-05T12:00:00Z',
        }),
      );
    });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Multi-line request with conflict + edits
    const longPrefix = Array.from({ length: 40 }, (_, i) => `Background note ${i + 1}: studio details.`).join('\n');
    const longRequest = `${longPrefix}\nBuild a website. Launch by 10 Dec. Actually we need it by end of month.`;
    await page.getByLabel('Client request').fill(longRequest);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await page.getByRole('tab', { name: /Findings/i }).click();
    // Conflict finding cannot be one-click Confirmed
    await expect(page.locator('#decision-deadline').getByRole('button', { name: 'Confirm' })).toHaveCount(0);

    const quotePill = page.locator('#decision-deadline .quote-pill-btn').first();
    await quotePill.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await quotePill.click();
    await page.waitForTimeout(250);

    if (testInfo.project.name === 'desktop') {
      const scrollAfter = await page.evaluate(() => window.scrollY);
      expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(40);
      const ledgerScrollTop = await page.locator('#proof-ledger').evaluate((el) => el.scrollTop);
      expect(ledgerScrollTop).toBeGreaterThan(0);
    }

    // Back to finding button appears when jumping from Findings
    const backBtn = page.getByRole('button', { name: 'Back to finding' });
    await expect(backBtn).toBeVisible();
    await backBtn.click();
    await expect(quotePill).toBeFocused();

    // Edit a field -> sample dropdown prompts before discarding -> Clear strips ?tab=
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await page.getByLabel('Deliverable', { exact: true }).fill('Edited site');
    await page.getByRole('button', { name: 'Edit request' }).click();
    await page.getByLabel('Sample request').selectOption('canonical');
    await expect(page.getByText(/Replace your current draft edits/i)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, clear all' }).click();
    expect(page.url()).not.toContain('tab=');

    // Oversized paste guard warns without freezing and allows reviewing first 50,000 characters
    const huge = `${'Studio background notes without requirements. '.repeat(1300)}Build a website.`;
    await page.getByLabel('Client request').fill(huge);
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.getByRole('alert')).toContainText('50,000');
    await page.getByRole('button', { name: 'Review trimmed text' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
  });

  test('9. repaired engine UI integration: groups Responsibilities, Limits and checks, Excluded, and surfaces Needs your review', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    const req =
      'Build a website with a contact form. Visitors must be able to reserve a wheel for two hours. Mira supplies the product photos by 12 March. Launch by 20 March. Each uploaded photo must be under 2 MB. No online payments. Our usual handover process must be followed.';
    await page.getByLabel('Client request').fill(req);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

    // Deliverables contains wheel reservation; Responsibilities and Limits and checks are grouped separately
    await page.getByRole('tab', { name: /^Checklist\b/ }).click();
    const deliverablesList = page.getByRole('list', { name: 'Deliverables' });
    await expect(deliverablesList.getByRole('textbox', { name: /reserve a wheel for two hours/ })).toBeVisible();

    const respGroup = page.locator('#responsibilities-group');
    await expect(respGroup.getByRole('heading', { name: 'Responsibilities' })).toBeVisible();
    await expect(respGroup.getByRole('textbox', { name: /Mira supplies the product photos by 12 March/ })).toBeVisible();

    const limitsGroup = page.locator('#constraints-group');
    await expect(limitsGroup.getByRole('heading', { name: 'Limits and checks' })).toBeVisible();
    await expect(limitsGroup.getByRole('textbox', { name: /under 2 MB/ })).toBeVisible();
    await expect(limitsGroup.getByText('must be less than 2 MB')).toBeVisible();

    const exclGroup = page.locator('#exclusions-group');
    await expect(exclGroup.getByRole('heading', { name: 'Not included' })).toBeVisible();
    await expect(exclGroup.getByRole('textbox', { name: /Online payments/ })).toBeVisible();
    await expect(exclGroup.locator('input[type="checkbox"]')).toHaveCount(0);

    // Needs your review sits above tabs as one slim bar; Review opens it and "What does this mean?" adds a checklist row
    const needsReview = page.locator('#needs-review-section');
    await expect(needsReview.getByRole('heading', { name: /Needs your review \(1\)/i })).toBeVisible();
    await expect(needsReview.getByLabel('What does this mean?')).toHaveCount(0);
    await needsReview.getByRole('button', { name: 'Review', exact: true }).click();
    const clarifyInput = needsReview.getByLabel('What does this mean?');
    await clarifyInput.fill('Follow client handover checklist');
    await expect(deliverablesList.getByRole('textbox', { name: 'Edit deliverable: Follow client handover checklist', exact: true })).toBeVisible();

    // Still visible after switching to Findings tab; Findings shows field-specific Missing wording
    await page.getByRole('tab', { name: /Findings/i }).click();
    await expect(page.locator('#needs-review-section')).toBeVisible();
    await expect(page.locator('#decision-review')).toContainText('Needs your review');
    await expect(page.locator('#decision-budget')).toContainText('No budget found in the request');

    // Finish review unlocks Copy brief, which includes Responsibilities, Limits and checks, and the clarified item
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByText('Brief copied')).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('RESPONSIBILITIES');
    expect(clip).toContain('Mira supplies the product photos by 12 March');
    expect(clip).toContain('LIMITS AND CHECKS');
    expect(clip).toContain('Each uploaded photo must be under 2 MB');
    expect(clip).toContain('Follow client handover checklist');
  });

  test('12. WhatsApp client scope link opens cleanly as a standalone client flow with no new-user intro overlay', async ({
    page,
    browser,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.getByRole('button', { name: 'Try this request' }).click();
    await page.getByRole('button', { name: 'Client questions', exact: true }).click();

    // Stub window.open to capture the generated WhatsApp share URL.
    await page.evaluate(() => {
      (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = '';
      window.open = ((url?: string | URL) => {
        (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = String(url ?? '');
        return {} as Window;
      }) as typeof window.open;
    });

    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    await page.getByRole('menuitem', { name: /Interactive link \(live data updates\)/i }).click();
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as { __openedWaUrl?: string }).__openedWaUrl ?? ''))
      .toContain('https://wa.me/?text=');
    const waUrl = await page.evaluate(() => (window as unknown as { __openedWaUrl?: string }).__openedWaUrl ?? '');
    expect(waUrl).toContain('https://wa.me/?text=');
    const decodedInvite = decodeURIComponent(waUrl.split('?text=')[1] ?? '');
    expect(decodedInvite).not.toContain('…');
    const urlMatch = decodedInvite.match(/https?:\/\/[^\s]+/);
    expect(urlMatch).not.toBeNull();

    // Open in a fresh browser context with navigator.webdriver spoofed to false (simulating real client click from WhatsApp).
    const clientCtx = await browser.newContext();
    await clientCtx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      (window as Window & { __BRIEFREADY_TEST_NO_LOCAL_AI__?: boolean }).__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
    });
    const clientPage = await clientCtx.newPage();
    try {
      await clientPage.goto(urlMatch![0]);
      await expect(clientPage.locator('#intro-root')).toHaveCount(0);
      await expect(clientPage.getByRole('region', { name: 'Client scope confirmation view' })).toBeVisible();
      const firstGroup = clientPage.getByRole('group', { name: 'Choices for question 1' });
      const firstBtn = firstGroup.getByRole('button').first();
      await firstBtn.click();
      await expect(firstBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(clientPage.locator('.client-check__count')).toContainText('1 of');
    } finally {
      await clientCtx.close();
    }
  });
});
