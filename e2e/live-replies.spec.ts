import AxeBuilder from '@axe-core/playwright';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';

const GOLDEN_REQUEST = [
  'Build a 4-page website with a contact form and maybe a portal.',
  'No blog. Budget ₹25K. Launch around 19 March.',
  'Add HubSpot after launch.',
  'Deposit due on kickoff.',
].join(' ');

const SECOND_HUBSPOT_REQUEST = [
  'Build a 3-page landing site for Acme Logistics with a HubSpot integration.',
  'Budget ₹40,000. Launch by 28 April.',
].join(' ');

async function createIsolatedContext(
  browser: Browser,
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<{ context: BrowserContext; errors: string[] }> {
  const context = await browser.newContext(options);
  context.setDefaultTimeout(12_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.addInitScript(() => {
    (window as Window & { __BRIEFREADY_TEST_NO_LOCAL_AI__?: boolean }).__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
  });
  const errors: string[] = [];
  context.on('page', (p) => {
    p.on('dialog', (d) => {
      void d.accept();
    });
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    p.on('pageerror', (e) => errors.push(e.message));
  });
  return { context, errors };
}

async function assertCleanAxe(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
  expect(
    res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
    `Axe violations on ${label}`,
  ).toEqual([]);
}

async function startGoldenDraft(page: Page) {
  await page.goto('/');
  await page.getByLabel('Client request').fill(GOLDEN_REQUEST);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

  // Move HubSpot from Later into Launch in the working draft while leaving original request intact.
  await page.getByRole('button', { name: /Move to launch.*"HubSpot"/i }).click();
  await expect(page.locator('.bp-row', { hasText: 'Integrations' }).locator('.bp-row__items')).toContainText('HubSpot');
  await expect(page.locator('.brief-page__source')).toContainText('Add HubSpot after launch.');

  // Set Deadline to 19 March in the working draft.
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  const expandDeadline = page.locator('#open-edit-deadline');
  if (await expandDeadline.isVisible().catch(() => false)) await expandDeadline.click();
  await page.getByLabel('Deadline', { exact: true }).fill('19 March');
  await page.getByRole('button', { name: 'Simple view', exact: true }).click();
}

async function ensureQuestionIncludedById(page: Page, id: string, wording?: string) {
  const check = page.locator(`#outgoing-check-${id}`);
  if (await check.count()) {
    if (!(await check.isChecked())) await check.check();
    if (wording) await page.locator(`#outgoing-text-${id}`).fill(wording);
    return true;
  }
  return false;
}

async function goToBriefEditorFromAsk(page: Page) {
  await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
}

test.describe('Phase 1 & Phase 5 — Live Replies (Checks 01–08) and Unified ShareDesk / Finish Review (Checks 21–25)', () => {
  test('Checks 01–07: live two-context round trip, privacy boundary, deliberate v2 update, in-progress preservation, 409/idempotent retry, mixed auto-apply + scoped Undo', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Runs Owner desktop + Client mobile in two independent browser contexts');
    test.setTimeout(90_000);

    const ownerEnv = await createIsolatedContext(browser, { viewport: { width: 1440, height: 900 } });
    const clientEnv = await createIsolatedContext(browser, {
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
    });

    try {
      const ownerPage = await ownerEnv.context.newPage();
      const clientPage = await clientEnv.context.newPage();

      await startGoldenDraft(ownerPage);

      // Go to Client questions and check ShareDesk (Checks 21 & 22)
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      const shareDesk = ownerPage.getByRole('region', { name: 'Share with your client' });
      await expect(shareDesk).toBeVisible();

      // Check 21 & 22: No visible scope code (#XXXX) in ShareDesk, unified text/link mode toggle, clear Gmail vs Email labels
      await expect(shareDesk).not.toContainText(/#[0-9A-F]{4}\b/);
      await expect(shareDesk.getByRole('button', { name: 'Questions as text' })).toHaveAttribute('aria-pressed', 'true');
      await expect(shareDesk.getByRole('button', { name: 'Interactive link' })).toHaveAttribute('aria-pressed', 'false');
      await expect(shareDesk.getByRole('button', { name: 'Gmail', exact: true })).toHaveAttribute(
        'title',
        'Gmail web compose (opens in browser)',
      );
      await expect(shareDesk.getByRole('button', { name: 'Email', exact: true })).toHaveAttribute(
        'title',
        'Default email app on your device',
      );

      // Check 23: Before Finish review, final exports are hidden while ShareDesk is available
      await expect(ownerPage.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Open in AI', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Print / Save PDF', exact: true })).toHaveCount(0);

      // Include both q-deadline (keeps decision: 'deadline' so context tracks 19 -> 22 -> 25 March) and q-acceptance,
      // and keep total included <= 7 so q-acceptance stays inside the 7-question client payload.
      await ownerPage.getByRole('button', { name: /^Preview all \(/ }).click();
      const hostingCheck = ownerPage.locator('#outgoing-check-q-hosting');
      if (await hostingCheck.isChecked()) await hostingCheck.uncheck();
      expect(await ensureQuestionIncludedById(ownerPage, 'q-deadline', 'Can we launch on 19 March?')).toBe(true);
      expect(await ensureQuestionIncludedById(ownerPage, 'q-acceptance')).toBe(true);

      // Switch to Interactive link and Preview as client (Check 01: Preview must create 0 real replies)
      await shareDesk.getByRole('button', { name: 'Interactive link' }).click();
      await shareDesk.getByRole('button', { name: 'Preview as client' }).click();
      const previewRegion = shareDesk.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(previewRegion).toBeVisible();
      await expect(ownerPage.locator('.live-inbox')).toHaveCount(0);
      await shareDesk.getByRole('button', { name: 'Hide client preview' }).click();

      // Create live link (v1)
      await shareDesk.getByRole('button', { name: 'Create live link' }).click();
      await expect(shareDesk.getByRole('status')).toContainText(/Published · v1/);
      await shareDesk.getByRole('button', { name: 'Copy client link' }).click();
      const liveUrl = await ownerPage.evaluate(() => navigator.clipboard.readText());
      expect(liveUrl).toContain('#live=');

      // Client opens #live= in completely independent mobile browser context
      await clientPage.goto(liveUrl);
      const clientView = clientPage.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(clientView).toBeVisible();
      await expect(clientView).toContainText('Version 1 · No login needed');
      await expect(clientView).toContainText('HubSpot');
      await expect(clientView).toContainText('Current detail · 19 March');

      // Check 02: Private request text, notes, draft history, owner controls must NOT exist on #live=
      const clientHtml = await clientPage.content();
      expect(clientHtml).not.toContain('Deposit due on kickoff');
      expect(clientHtml).not.toContain('Add HubSpot after launch');
      await expect(clientPage.getByRole('button', { name: /Stop sharing/i })).toHaveCount(0);
      await expect(clientPage.getByRole('button', { name: /Finish review/i })).toHaveCount(0);
      await expect(clientPage.getByRole('button', { name: /Update shared link/i })).toHaveCount(0);
      await expect(clientPage.getByRole('button', { name: /Edit request/i })).toHaveCount(0);
      await assertCleanAxe(clientPage, 'Live client v1 mobile');

      // Locate sign-off question & launch date question in Client view by stable question ID
      const signoffQuestion = clientView.locator('.client-check__q:has(#client-custom-q-acceptance)');
      const dateQuestion = clientView.locator('.client-check__q:has(#client-custom-q-deadline)');

      // Check 01: Client submits "Rohan" for written content -> arrives automatically in Owner without copy/paste/refresh
      // (keeping q-acceptance open for Checks 03–06 "Priya" preservation + auto-apply!)
      await clientView.locator('#client-custom-q-content').fill('Rohan');
      await clientView.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView.locator('.live-client__receipt')).toContainText('Answers received');
      await expect(clientView.locator('.live-client__receipt')).toContainText('Reply 1 for version 1 reached this project.');

      // Owner sees reply automatically via polling (Check 01 & Check 06 auto-apply)
      await expect(ownerPage.locator('.live-inbox')).toBeVisible({ timeout: 10_000 });
      await expect(ownerPage.locator('.live-inbox')).toContainText('1 applied');
      await expect(ownerPage.locator('.live-inbox')).toContainText('Rohan');

      // Clear client sessionStorage to start a fresh second visit on v1 for Check 03 & Check 04
      await clientPage.evaluate(() => window.sessionStorage.clear());
      await clientPage.reload();
      await expect(clientView).toContainText('Version 1 · No login needed');

      // Check 04 setup: Client enters in-progress answers ("Yes" for date + "Priya" for sign-off) WITHOUT submitting
      await dateQuestion.locator('input[type="text"]').fill('Yes');
      await signoffQuestion.locator('input[type="text"]').fill('Priya');

      // Check 03: Owner edits 19 March -> 22 March privately (Client MUST still see 19 March / v1)
      await goToBriefEditorFromAsk(ownerPage);
      await ownerPage.getByLabel('Deadline', { exact: true }).fill('22 March');
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await expect(shareDesk.getByRole('status')).toContainText(/Unpublished changes/);

      // Wait one poll cycle on Client to prove 22 March never leaks before Update shared link
      await clientPage.waitForTimeout(4500);
      await expect(clientView).toContainText('Version 1 · No login needed');
      await expect(clientView).not.toContainText('22 March');

      // Now Owner settles on 25 March and clicks Update shared link -> publishes v2 on SAME URL
      await goToBriefEditorFromAsk(ownerPage);
      await ownerPage.getByLabel('Deadline', { exact: true }).fill('25 March');
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await expect(shareDesk.getByRole('button', { name: 'Update shared link' })).toBeEnabled();
      await shareDesk.getByRole('button', { name: 'Update shared link' }).click();
      await expect(shareDesk.getByRole('status')).toContainText(/Published · v2/);
      await shareDesk.getByRole('button', { name: 'Copy client link' }).click();
      expect(await ownerPage.evaluate(() => navigator.clipboard.readText())).toBe(liveUrl);

      // Check 04: Client receives v2; in-progress "Yes" & "Priya" stay preserved; changed date highlights for reconfirmation
      await expect(clientView).toContainText('Version 2 · No login needed', { timeout: 10_000 });
      await expect(clientView).toContainText('Current detail · 25 March');
      await expect(dateQuestion).toContainText('Question changed');
      await expect(dateQuestion).toContainText('Previous detail · 19 March');
      await expect(dateQuestion).toContainText('Your previous answer · Yes');
      await expect(signoffQuestion.locator('input[type="text"]')).toHaveValue('Priya');
      await expect(signoffQuestion).not.toContainText('Question changed');
      await expect(clientView.getByRole('button', { name: 'Submit answers' })).toBeDisabled();

      // Confirm changed date answer -> Submit becomes enabled
      await dateQuestion.getByRole('button', { name: 'Confirm answer' }).click();
      await expect(clientView.getByRole('button', { name: 'Submit answers' })).toBeEnabled();

      // Check 05: Simultaneous edit + submission (409 conflict) + idempotent submission ID retry
      await goToBriefEditorFromAsk(ownerPage);
      await ownerPage.getByLabel('Pages or screens', { exact: true }).fill('4 pages (Home, Services, About, Contact)');
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await shareDesk.getByRole('button', { name: 'Update shared link' }).click();
      await expect(shareDesk.getByRole('status')).toContainText(/Published · v3/);

      // Client (still on v2) clicks Submit answers -> gets 409 conflict & refreshes to v3 preserving answers
      await clientView.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView).toContainText('Version 3 · No login needed', { timeout: 10_000 });
      await expect(clientView).toContainText(/updated this link before your answers arrived/i);
      await expect(signoffQuestion.locator('input[type="text"]')).toHaveValue('Priya');
      await expect(dateQuestion.locator('input[type="text"]')).toHaveValue('Yes');

      // Enter a hedge on dateQuestion and simulate dropped network response on submit -> verify same submission ID retried!
      await dateQuestion.locator('input[type="text"]').fill('Maybe 26 March');

      const submittedIds: string[] = [];
      let failOnce = true;
      await clientPage.route('**/api/share', async (route) => {
        const req = route.request();
        const body = req.postDataJSON() as { action?: string; reply?: { id?: string } };
        if (body.action === 'submit' && body.reply?.id) {
          submittedIds.push(body.reply.id);
          if (failOnce) {
            failOnce = false;
            return route.abort('failed');
          }
        }
        return route.continue();
      });

      await clientView.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView.getByRole('alert')).toContainText(/No receipt yet/i);
      await expect(clientView.getByRole('button', { name: 'Retry submission' })).toBeVisible();

      await clientView.getByRole('button', { name: 'Retry submission' }).click();
      await expect(clientView.locator('.live-client__receipt')).toContainText('Answers received', { timeout: 10_000 });
      expect(submittedIds).toHaveLength(2);
      expect(submittedIds[0]).toBe(submittedIds[1]);

      // Check 06 & 07: Owner receives Reply 2 -> "Priya" auto-applies while "Maybe 26 March" is flagged for review
      await expect(ownerPage.locator('.live-inbox')).toContainText('to review', { timeout: 10_000 });
      await expect(ownerPage.locator('.live-inbox')).toContainText('Maybe 26 March');
      await expect(ownerPage.locator('.live-inbox')).toContainText('Priya');

      // Undo ONLY "Priya" without losing later Pages edit and without reapplying after reload
      if (!(await ownerPage.locator('.live-inbox').evaluate((el: HTMLDetailsElement) => el.open))) {
        await ownerPage.locator('.live-inbox summary').click();
      }
      const priyaRow = ownerPage.locator('.reply-entry', { hasText: 'Priya' }).first();
      await priyaRow.getByRole('button', { name: 'Undo answer' }).click();
      await expect(priyaRow).toContainText('undone');
      await expect(ownerPage.locator('.live-inbox')).toContainText('Maybe 26 March');

      await goToBriefEditorFromAsk(ownerPage);
      await expect(ownerPage.getByLabel('Pages or screens', { exact: true })).toHaveValue(
        '4 pages (Home, Services, About, Contact)',
      );
      await ownerPage.reload();
      await expect(ownerPage.getByLabel('Pages or screens', { exact: true })).toHaveValue(
        '4 pages (Home, Services, About, Contact)',
      );
      await expect(ownerPage.locator('.reply-entry', { hasText: 'Priya' }).first()).toContainText('undone');

      // Check 02: Stop sharing revokes link so Client cannot submit while Owner keeps brief
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await shareDesk.getByRole('button', { name: 'Stop sharing' }).click();
      await expect(shareDesk.getByRole('button', { name: 'Create live link' })).toBeVisible();
      await expect(ownerPage.locator('.stepper')).toBeVisible();

      await clientPage.reload();
      await expect(clientPage.getByRole('alert')).toContainText(/expired or sharing stopped/i, { timeout: 10_000 });

      await assertCleanAxe(ownerPage, 'Owner desktop after live roundtrip');
      expect(ownerEnv.errors).toEqual([]);
      const unexpectedClientErrors = clientEnv.errors.filter(
        (e) =>
          !/Failed to load resource: net::ERR_FAILED/i.test(e) &&
          !/Failed to load resource: the server responded with a status of (?:409 \(Conflict\)|410 \(Gone\))/i.test(e),
      );
      expect(unexpectedClientErrors).toEqual([]);
    } finally {
      await ownerEnv.context.close();
      await clientEnv.context.close();
    }
  });

  test('Checks 06–08: auto-apply unchanged open question, undo date only without reapplying, closed browser / two tabs / 2nd HubSpot project isolation', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Multi-context recovery and project isolation');
    test.setTimeout(90_000);

    const ownerEnv = await createIsolatedContext(browser, { viewport: { width: 1440, height: 900 } });
    const clientEnv = await createIsolatedContext(browser, {
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
    });

    try {
      const owner1 = await ownerEnv.context.newPage();
      const clientPage = await clientEnv.context.newPage();

      // Project 1: Golden request (with HubSpot moved to Launch)
      await owner1.goto('/');
      await owner1.getByLabel('Client request').fill(
        'Build a 4-page website with a contact form and maybe a portal. No blog. Budget ₹25K. Add HubSpot after launch.',
      );
      await owner1.getByRole('button', { name: 'Review request', exact: true }).click();
      await owner1.getByRole('button', { name: /Move to launch.*"HubSpot"/i }).click();

      // Create live link for Project 1 (Deadline and Acceptance are both open!)
      await owner1.getByRole('button', { name: 'Ask client', exact: true }).click();
      await owner1.getByRole('button', { name: /^Preview all \(/ }).click();
      expect(await ensureQuestionIncludedById(owner1, 'q-deadline')).toBe(true);
      expect(await ensureQuestionIncludedById(owner1, 'q-acceptance')).toBe(true);
      const shareDesk = owner1.getByRole('region', { name: 'Share with your client' });
      await shareDesk.getByRole('button', { name: 'Interactive link' }).click();
      await shareDesk.getByRole('button', { name: 'Create live link' }).click();
      await expect(shareDesk.getByRole('status')).toContainText(/Published · v1/);
      await shareDesk.getByRole('button', { name: 'Copy client link' }).click();
      const project1Url = await owner1.evaluate(() => navigator.clipboard.readText());

      // Project 2: Second HubSpot project created & saved in same browser
      await owner1.locator('.stepper__btn', { hasText: 'Brief' }).click();
      await owner1.getByRole('button', { name: 'Edit request', exact: true }).click();
      await owner1.getByLabel('Client request').fill(SECOND_HUBSPOT_REQUEST);
      await owner1.getByRole('button', { name: 'Review request', exact: true }).click();
      await expect(owner1.locator('.brief-page')).toContainText('Acme Logistics');
      await owner1.getByRole('button', { name: /Saved briefs/i }).click();
      const drawer1 = owner1.getByRole('dialog', { name: /Saved briefs/i });
      await drawer1.getByRole('button', { name: 'Save current brief' }).click();
      await expect(drawer1.locator('.saved-briefs__list li')).toHaveCount(2);
      await drawer1.getByRole('button', { name: 'Close' }).click();

      // While Owner is on Project 2 (or away), Client submits clear answers to Project 1 ("19 March" for Deadline, "Priya" for Sign-off)
      await clientPage.goto(project1Url);
      const clientView = clientPage.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(clientView).toBeVisible();
      await clientView.locator('#client-custom-q-deadline').fill('19 March');
      await clientView.locator('#client-custom-q-acceptance').fill('Priya');
      await clientView.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView.locator('.live-client__receipt')).toContainText('Answers received');

      // Project 2 MUST remain completely isolated (0 replies from Project 1!)
      await owner1.waitForTimeout(4500);
      await expect(owner1.locator('.live-inbox')).toHaveCount(0);
      await expect(owner1.locator('.brief-page')).not.toContainText('19 March');
      await expect(owner1.locator('.brief-page')).not.toContainText('Priya');

      // Simulate closed browser: export storageState (localStorage only, fresh empty sessionStorage) into a brand-new Owner context
      const state = await ownerEnv.context.storageState();
      const reopenedEnv = await createIsolatedContext(browser, {
        viewport: { width: 1440, height: 900 },
        storageState: state,
      });

      try {
        const reopenedOwner = await reopenedEnv.context.newPage();
        await reopenedOwner.goto('/');
        await reopenedOwner.getByRole('button', { name: /Saved briefs/i }).click();
        const drawer2 = reopenedOwner.getByRole('dialog', { name: /Saved briefs/i });
        await drawer2.locator('.saved-briefs__list li', { hasText: /25K|portal/i }).first().getByRole('button', { name: /^Open\b/i }).click();

        // Pending replies are recovered ONCE under Project 1!
        await expect(reopenedOwner.locator('.live-inbox')).toBeVisible({ timeout: 10_000 });
        await expect(reopenedOwner.locator('.live-inbox')).toContainText('19 March');

        // Make a later edit (Pages -> 5 pages) then Undo ONLY the date in LiveInbox
        await reopenedOwner.locator('.stepper__btn', { hasText: 'Brief' }).click();
        await reopenedOwner.getByRole('button', { name: 'Open full editor', exact: true }).click();
        await reopenedOwner.getByLabel('Pages or screens', { exact: true }).fill('5 pages');
        await reopenedOwner.locator('.live-inbox summary').click();
        const deadlineInboxRow = reopenedOwner.locator('.reply-entry', { hasText: '19 March' }).first();
        await deadlineInboxRow.getByRole('button', { name: 'Undo answer' }).click();
        await expect(deadlineInboxRow).toContainText('undone');

        // Later edit ("5 pages") and "Priya" stay intact; Deadline reverted; reload does NOT reapply
        await expect(reopenedOwner.getByLabel('Pages or screens', { exact: true })).toHaveValue('5 pages');
        const openDeadlineBtn = reopenedOwner.locator('#open-edit-deadline');
        if (await openDeadlineBtn.isVisible().catch(() => false)) {
          await expect(openDeadlineBtn).toBeVisible();
        } else {
          await expect(reopenedOwner.getByLabel('Deadline', { exact: true })).toHaveValue('');
        }
        await reopenedOwner.reload();
        await expect(reopenedOwner.getByLabel('Pages or screens', { exact: true })).toHaveValue('5 pages');
        await expect(reopenedOwner.locator('.reply-entry', { hasText: '19 March' }).first()).toContainText('undone');

        // Two-tab check in reopenedEnv: second tab opens Project 1 without duplicating replies
        const tab2 = await reopenedEnv.context.newPage();
        await tab2.goto('/');
        await tab2.getByRole('button', { name: /Saved briefs/i }).click();
        await tab2.getByRole('dialog', { name: /Saved briefs/i }).locator('.saved-briefs__list li', { hasText: /25K|portal/i }).first().getByRole('button', { name: /^Open\b/i }).click();
        await expect(tab2.locator('.live-inbox')).toContainText('undone');
        await expect(tab2.locator('.live-inbox .reply-entry', { hasText: '19 March' })).toHaveCount(1);
      } finally {
        await reopenedEnv.context.close();
      }

      expect(ownerEnv.errors).toEqual([]);
      expect(clientEnv.errors).toEqual([]);
    } finally {
      await ownerEnv.context.close();
      await clientEnv.context.close();
    }
  });

  test('Checks 21–25: Finish review unlocks exports, exact unresolved issues across Brief/AI prompt/SPEC/Print, wording edit preserves finish while significant edit reopens', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      window.open = (() => ({ closed: false } as Window)) as typeof window.open;
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
      };
    });

    await startGoldenDraft(page);

    // Check 23: Pre-Finish state hides Copy brief, Copy as AI prompt, Open in AI, Print / Save PDF
    await expect(page.getByRole('button', { name: 'Finish review', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open in AI', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toHaveCount(0);

    // Before Finish review, browser print marks working copy as draft without sign-off sheet
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('.print-sheet')).toContainText('Working draft');
    await expect(page.getByText('Client approval & date')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // Finish review even with unresolved issues (portal + open sign-off)
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open in AI', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeVisible();

    // Check 24: "These issues are not resolved" in app, Copy brief, Copy as AI prompt, SPEC.md, and Print sheet
    const issueSection = page.locator('.review-issues');
    await expect(issueSection).toContainText('These issues are not resolved');
    const appIssues = await issueSection.locator('li span').allTextContents();
    expect(appIssues.length).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
    const briefClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(briefClip).toContain('These issues are not resolved');
    for (const issue of appIssues) {
      expect(briefClip).toContain(issue);
    }

    await page.getByRole('button', { name: 'Copy as AI prompt', exact: true }).click();
    const promptClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(promptClip).toContain('These issues are not resolved');
    for (const issue of appIssues) {
      expect(promptClip).toContain(issue);
    }

    await page.getByRole('button', { name: 'Open in AI', exact: true }).click();
    await page.getByRole('button', { name: 'Coding-agent SPEC.md', exact: true }).click();
    await page.getByRole('button', { name: /Open in ChatGPT/i }).click();
    const specClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(specClip).toContain('These issues are not resolved');
    for (const issue of appIssues) {
      expect(specClip).toContain(issue);
    }

    await page.getByRole('button', { name: 'Print / Save PDF', exact: true }).click();
    await expect(page.locator('.print-sheet')).toContainText('These issues are not resolved');
    await expect(page.locator('.print-sheet')).toContainText('Client approval & date');
    for (const issue of appIssues) {
      await expect(page.locator('.print-sheet')).toContainText(issue);
    }
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // Check 25: Equivalent wording edit (₹25K -> ₹25,000) preserves finished review and updates exports
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByLabel('Budget', { exact: true }).fill('₹25,000');
    await expect(page.locator('.agreement-update')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('₹25,000');

    // Changing amount (₹25,000 -> ₹30,000) reopens review and pauses exports until Finish review again
    await page.getByLabel('Budget', { exact: true }).fill('₹30,000');
    await expect(page.locator('.agreement-update')).toContainText('The brief changed after review');
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Finish review', exact: true })).toBeVisible();

    // Finish again unlocks updated ₹30,000 brief
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('₹30,000');
  });
});
