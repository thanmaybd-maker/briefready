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

      // Check 21 & 22: No visible scope code (#XXXX) in ShareDesk, unified 2-option channel menu (no split mode toggle), clear Gmail vs Email labels
      await expect(shareDesk).not.toContainText(/#[0-9A-F]{4}\b/);
      await expect(shareDesk.getByRole('button', { name: 'Questions as text', exact: true })).toHaveCount(0);
      await expect(shareDesk.getByRole('button', { name: 'Interactive link', exact: true })).toHaveCount(0);
      await expect(shareDesk.getByRole('button', { name: 'Gmail', exact: true })).toHaveAttribute(
        'title',
        'Gmail web compose (opens in browser)',
      );
      await expect(shareDesk.getByRole('button', { name: 'Email', exact: true })).toHaveAttribute(
        'title',
        'Default email app on your device',
      );
      for (const ch of ['WhatsApp', 'Gmail', 'Email'] as const) {
        await shareDesk.getByRole('button', { name: ch, exact: true }).click();
        const menu = shareDesk.getByRole('menu', { name: new RegExp(`Choose how to send via ${ch}`, 'i') });
        await expect(menu.getByRole('menuitem', { name: /Copy questions/i })).toBeVisible();
        await expect(menu.getByRole('menuitem', { name: /Interactive link \(live data updates\)/i })).toBeVisible();
        await ownerPage.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
      }

      // Check 23: Before Finish review, final exports are hidden while ShareDesk is available
      await expect(ownerPage.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Open in AI', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Print / Save PDF', exact: true })).toHaveCount(0);
      await expect(ownerPage.getByRole('button', { name: 'Download .md', exact: true })).toHaveCount(0);

      // All open questions up to 30 are shown up front (Preview all is open by default).
      expect(await ensureQuestionIncludedById(ownerPage, 'q-deadline', 'Can we launch on 19 March?')).toBe(true);
      expect(await ensureQuestionIncludedById(ownerPage, 'q-acceptance')).toBe(true);

      // Preview as client directly from unified ShareDesk (Check 01: Preview must create 0 real replies)
      await shareDesk.getByRole('button', { name: 'Preview as client' }).click();
      const previewRegion = shareDesk.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(previewRegion).toBeVisible();
      await expect(ownerPage.locator('.live-inbox')).toHaveCount(0);
      await shareDesk.getByRole('button', { name: 'Hide client preview' }).click();

      // Create & copy live link (v1) via unified Copy interactive link
      await shareDesk.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
      await expect(shareDesk.getByRole('status').first()).toContainText(/Synced live · v1 · Same link updates automatically/);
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

      // Owner sees reply automatically via polling (Check 01 & Check 06 auto-apply) + live notification banner + Version 1 group
      await expect(ownerPage.locator('#live-reply-review')).toBeVisible({ timeout: 10_000 });
      await expect(ownerPage.locator('#live-reply-review')).toContainText('Version 1');
      await expect(ownerPage.locator('#live-reply-review')).toContainText('1 applied');
      await expect(ownerPage.locator('#live-reply-review')).toContainText('Rohan');
      await expect(ownerPage.locator('.reply-toast--live')).toContainText(/Client replied on Version 1/i);

      // Applying "Rohan" resolves q-content, so debounced auto-sync publishes v2 automatically.
      await expect(shareDesk.getByRole('status').first()).toContainText(/Synced live · v2/, { timeout: 10_000 });
      await expect(ownerPage.locator('#live-reply-review')).toContainText('Waiting for Version 2');

      // Clear client sessionStorage to start a fresh visit on v2 for Check 04
      await clientPage.evaluate(() => window.sessionStorage.clear());
      await clientPage.reload();
      await expect(clientView).toContainText('Version 2 · No login needed');

      // Check 04 setup: Client enters in-progress answers ("Yes" for date + "Priya" for sign-off) WITHOUT submitting
      await dateQuestion.locator('input[type="text"]').fill('Yes');
      await signoffQuestion.locator('input[type="text"]').fill('Priya');

      // Check 04 (Q14 superseding Q04): Owner edits Deadline to 25 March -> auto-syncs v3 on SAME URL without clicking Update shared link!
      await goToBriefEditorFromAsk(ownerPage);
      await ownerPage.getByLabel('Deadline', { exact: true }).fill('25 March');
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await expect(shareDesk.getByRole('button', { name: 'Update shared link' })).toHaveCount(0);
      await expect(shareDesk.getByRole('status').first()).toContainText(/Synced live · v3/, { timeout: 10_000 });
      await expect(ownerPage.locator('#live-reply-review')).toContainText('Waiting for Version 3');
      await expect(ownerPage.locator('#live-reply-review')).toContainText('Based on updated requirements');
      await shareDesk.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
      expect(await ownerPage.evaluate(() => navigator.clipboard.readText())).toBe(liveUrl);

      // Check 04: Client receives v3; in-progress "Yes" & "Priya" stay preserved; changed date highlights for reconfirmation
      await expect(clientView).toContainText('Version 3 · No login needed', { timeout: 10_000 });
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
      // Hold client's background version poll while Owner auto-syncs v4 so Client submits v3 against v4 and hits 409!
      const holdClientPoll = async (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
        const body = route.request().postDataJSON() as { action?: string; version?: number };
        if (body?.action === 'read' && typeof body.version === 'number') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ version: body.version }),
          });
        }
        return route.continue();
      };
      await clientPage.route('**/api/share', holdClientPoll);

      await goToBriefEditorFromAsk(ownerPage);
      await ownerPage.getByLabel('Pages or screens', { exact: true }).fill('4 pages (Home, Services, About, Contact)');
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      await expect(shareDesk.getByRole('status').first()).toContainText(/Synced live · v4/, { timeout: 10_000 });

      // Client (still on v3) clicks Submit answers -> gets 409 conflict & refreshes to v4 preserving answers
      await clientView.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView).toContainText('Version 4 · No login needed', { timeout: 10_000 });
      await expect(clientView).toContainText(/updated this link to Version 4 based on new requirements before your answers arrived/i);
      await expect(signoffQuestion.locator('input[type="text"]')).toHaveValue('Priya');
      await expect(dateQuestion.locator('input[type="text"]')).toHaveValue('Yes');
      await clientPage.unroute('**/api/share', holdClientPoll);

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
      await expect(shareDesk.getByRole('button', { name: 'Stop sharing' })).toHaveCount(0);
      await expect(shareDesk.getByRole('button', { name: 'Copy interactive link', exact: true })).toBeVisible();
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

      // Create live link for Project 1 (Deadline and Acceptance are both open; Preview all is open by default)
      await owner1.getByRole('button', { name: 'Ask client', exact: true }).click();
      expect(await ensureQuestionIncludedById(owner1, 'q-deadline')).toBe(true);
      expect(await ensureQuestionIncludedById(owner1, 'q-acceptance')).toBe(true);
      const shareDesk = owner1.getByRole('region', { name: 'Share with your client' });
      await shareDesk.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
      await expect(shareDesk.getByRole('status').first()).toContainText(/Synced live · v1/);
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

    // Check 23 & Problem 7: Navigate to Step 3 Client questions -> 0 final export buttons before Finish review,
    // and clicking Finish review right at the end of Step 3 unlocks all 5 exports right in place!
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Finish review', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open in AI', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download .md', exact: true })).toHaveCount(0);

    // Before Finish review, browser print marks working copy as draft without sign-off sheet
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('.print-sheet')).toContainText('Working draft');
    await expect(page.getByText('Client approval & date')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // Finish review right at the end of Step 3 -> unlocks all 5 exports right there without jumping away!
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Client questions|Ready to send/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open in AI', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download .md', exact: true })).toBeVisible();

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
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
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

  test('UX 7 Fixes E2E: clean Your brief, crisp Original request + 3-color Scope columns, unified ShareDesk, AI-guess reply override & >7 open questions', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.getByLabel('Client request').fill(
      'Build a website for our pottery studio in Mysuru. Maybe add a blog in phase 2. No online payments.',
    );
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Problem 1: Neither Copy questions for client nor Paste client reply exist on Your brief
    await expect(page.getByRole('button', { name: /Copy questions for client/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Paste client reply/i })).toHaveCount(0);

    // Problem 5 setup: Click Let AI decide on Budget (creates a pure AI guess)
    await page.getByRole('button', { name: /Let AI decide Budget/i }).click();
    await expect(page.locator('.bp-row', { hasText: 'Budget' })).toBeVisible();

    // Problems 2 & 3: Step 2 What changed has crisp Original request + centered Launch, Later & Not Included with 3 distinct colors
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await expect(page.getByRole('heading', { name: /Launch, Later & Not Included/i })).toBeVisible();
    const colors = await page.evaluate(() => {
      const getBg = (sel: string) => getComputedStyle(document.querySelector(sel)!).backgroundColor;
      return {
        launch: getBg('.scope-summary-col--launch'),
        later: getBg('.scope-summary-col--later'),
        excluded: getBg('.scope-summary-col--excluded'),
        align: getComputedStyle(document.querySelector('.scope-summary-block__head')!).textAlign,
      };
    });
    expect(colors.align).toBe('center');
    expect(new Set([colors.launch, colors.later, colors.excluded]).size).toBe(3);

    // Problem 6A: Step 3 shows ALL >7 open questions up front
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    const outgoingCount = await page.locator('.outgoing-preview__row').count();
    expect(outgoingCount).toBeGreaterThan(7);

    // Capture initial readiness before pasting client reply
    const beforeLabel = await page.getByRole('img', { name: /Brief readiness \d+ percent/ }).getAttribute('aria-label');
    const beforePct = Number(/Brief readiness (\d+) percent/.exec(beforeLabel ?? '')?.[1] ?? '0');

    // Problem 5: Copy text + paste comma-separated client reply overriding the AI guess -> brief updates & readiness % rises!
    await page.getByRole('button', { name: 'Copy message for the client', exact: true }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page
      .getByLabel(/Paste the client's reply/i)
      .fill('Budget is 40k, deadline 20 March, pages Home About Contact');
    await page.getByRole('button', { name: 'Check reply', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /Keep my wording/i })).toHaveCount(0);
    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();

    // Readiness % increased and brief shows the applied values
    const afterLabel = await page.getByRole('img', { name: /Brief readiness \d+ percent/ }).getAttribute('aria-label');
    const afterPct = Number(/Brief readiness (\d+) percent/.exec(afterLabel ?? '')?.[1] ?? '0');
    expect(afterPct).toBeGreaterThan(beforePct);

    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.locator('.brief-page')).toContainText(/40k|40,000/i);
    await expect(page.locator('.brief-page')).toContainText(/20 March/i);
    await expect(page.locator('.brief-page')).toContainText(/Home/i);
  });

  test('Independent QA Checks (06, 16, 19, 20, 25): restored brief & failed-storage cloud opt-out stay local, decimal deposit preserved, wording shortcut blocked on scope additions, and AI dismissals sync across panels', async ({
    page,
  }) => {
    let contentRefineCalls = 0;
    await page.route('**/api/refine**', async (route) => {
      const req = route.request();
      if (req.url().includes('check=1')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            providers: [{ name: 'gemini', configured: true, state: 'ready' }],
          }),
        });
      }
      if (req.method() === 'POST') contentRefineCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ suggestions: [], conflicts: [], additions: [] }),
      });
    });

    // Finding 2: Block localStorage writes for briefready.cloud-refinement -> uncheck Cloud refinement -> stays OFF across Review request!
    await page.addInitScript(() => {
      const origSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'briefready.cloud-refinement') {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        return origSet.call(this, key, value);
      };
    });

    const depositReq = 'Build a website with a contact form. Budget ₹25,000. The deposit is 12.5% on signing.';
    await page.goto('/');
    await page.getByLabel('Cloud refinement').uncheck();
    await expect(page.getByLabel('Cloud refinement')).not.toBeChecked();
    await page.getByLabel('Client request').fill(depositReq);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.getByLabel('Cloud refinement')).not.toBeChecked();
    expect(contentRefineCalls).toBe(0);

    // Finding 4: 12.5% deposit is preserved intact (never truncated to "12.")
    await expect(page.locator('.intelligent-edits dd', { hasText: 'The deposit is 12.5% on signing.' })).toBeVisible();

    // Finding 6: Dismiss in Also spotted -> stays dismissed in Brief -> Edit with AI and Checklist -> Edit with AI
    await page.getByRole('button', { name: /Not needed\s*The deposit is 12\.5% on signing\./i }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.locator('#panel-brief').getByRole('button', { name: /Edit with AI/i }).click();
    await expect(page.locator('#panel-brief .intelligent-edits')).not.toContainText('12.5% on signing');
    await page.getByRole('tab', { name: /^Checklist\b/ }).click();
    await page.locator('#panel-checklist').getByRole('button', { name: /Edit with AI/i }).click();
    await expect(page.locator('#panel-checklist .intelligent-edits')).not.toContainText('12.5% on signing');
    await page.locator('#panel-checklist').getByRole('button', { name: 'Show dismissed' }).click();
    await expect(page.locator('#panel-checklist .intelligent-edits')).toContainText('12.5% on signing');

    // Verify Brief sibling panel also shows the restored suggestion without local mismatch
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.locator('#panel-brief .intelligent-edits')).toContainText('12.5% on signing');

    // Finding 5: Adding "and online payments" to Core features must NOT offer "Only the wording changed"
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByLabel('Core features', { exact: true }).fill('A contact form and online payments');
    await expect(page.locator('.agreement-update')).toContainText('The brief changed after review');
    await expect(page.getByRole('button', { name: 'Only the wording changed' })).toHaveCount(0);
  });

  test('Independent QA Check 16 (Q11): restored saved brief keeps Cloud refinement OFF across Edit request and Review request with normal storage', async ({
    page,
  }) => {
    let contentRefineCalls = 0;
    const postedBodies: string[] = [];
    await page.route('**/api/refine**', async (route) => {
      const req = route.request();
      if (req.url().includes('check=1')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            providers: [{ name: 'gemini', configured: true, state: 'ready' }],
          }),
        });
      }
      if (req.method() === 'POST') {
        contentRefineCalls += 1;
        postedBodies.push(req.postData() ?? '');
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ suggestions: [], conflicts: [], additions: [] }),
      });
    });

    const originalReq = 'I want a website for a yoga instructor. The deposit is 12.5% on signing.';
    await page.goto('/');
    await page.getByLabel('Client request').fill(originalReq);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Save brief -> reload -> open from Saved briefs (global cloud preference stays ON)
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await page.getByRole('button', { name: 'Save current brief', exact: true }).click();
    await page.reload();

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    await drawer.getByRole('button', { name: /Open/i }).first().click();

    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.getByLabel('Cloud refinement')).not.toBeChecked();

    const callsBeforeEdit = contentRefineCalls;
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    await expect(page.getByLabel('Cloud refinement')).not.toBeChecked();
    await page.getByLabel('Client request').fill(`${originalReq} Launch on 19 March.`);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.getByLabel('Cloud refinement')).not.toBeChecked();
    expect(contentRefineCalls).toBe(callsBeforeEdit);
    for (const body of postedBodies) {
      expect(body).not.toMatch(/yoga|12\.5%|19 March/i);
    }
  });

  test('Browser Walkthrough 14 Dec (Findings 01–04, 06–08, 10): mobile 375x812 order (Your brief above Also spotted), clean B/C/A/D extraction, and responsive platform guard', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Creates its own 375x812 reducedMotion mobile context');
    test.setTimeout(60_000);

    const mob = await createIsolatedContext(browser, {
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    try {
      const page = await mob.context.newPage();

      // Input C on mobile with reduced motion: check Finding 10 (Your brief heading before Also spotted) + Findings 03 & 04
      const inputC =
        'We need a WordPress website for a wedding photographer. Show a gallery of 70 photos and a contact form. No e-commerce. We already have the domain and hosting. We can pay 50% upfront and 50% on delivery. The total fee is ₹50,000. Include two rounds of revisions.';
      await page.goto('/');
      await page.getByLabel('Client request').fill(inputC);
      await page.getByRole('button', { name: 'Review request', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

      const headingBox = await page.getByRole('heading', { name: 'Your brief', exact: true }).boundingBox();
      const spottedBox = await page.locator('.intelligent-edits').boundingBox();
      const scrollY = await page.evaluate(() => window.scrollY);
      expect(scrollY).toBe(0);
      expect(headingBox).toBeTruthy();
      expect(spottedBox).toBeTruthy();
      expect(headingBox!.y).toBeLessThan(spottedBox!.y);
      expect(headingBox!.y).toBeLessThan(350);

      // Finding 03: payment schedule in Also spotted -> Add -> shows in Budget & Markdown export
      await expect(page.locator('.intelligent-edits dd', { hasText: 'We can pay 50% upfront and 50% on delivery.' })).toBeVisible();
      await page.getByRole('button', { name: /Add\s*We can pay 50% upfront and 50% on delivery\./i }).click();
      await expect(page.locator('.bp-row', { hasText: 'Budget' })).toContainText('50% upfront and 50% on delivery');

      // Finding 04 on Input C: revision limit is in Acceptance, not Core features
      await expect(page.locator('.bp-row', { hasText: 'Acceptance and sign-off' })).toContainText('Include two rounds of revisions');
      await expect(page.locator('.bp-row', { hasText: 'Core features' })).not.toContainText(/revision/i);

      // Input B on a fresh 375x812 mobile page: Findings 02, 04, 07, 08
      const pageB = await mob.context.newPage();
      const inputB =
        'Hi, we need a website for Clay Room, a pottery studio in Pune. We need Home, Classes, Gallery and Contact pages. Visitors should book a wheel for two hours and pay a deposit. Use Razorpay. No online store. We will supply photos and copy. Budget ₹25,000. Launch by 19 March 2027. Priya signs off. Two rounds of revisions are included.';
      await pageB.goto('/');
      await pageB.getByLabel('Client request').fill(inputB);
      await pageB.getByRole('button', { name: 'Review request', exact: true }).click();
      await expect(pageB.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

      await expect(pageB.locator('.bp-row', { hasText: 'Core features' })).not.toContainText(/Pottery studio in Pune/i);
      await expect(pageB.locator('.bp-row', { hasText: 'Acceptance and sign-off' })).toContainText('Priya signs off');
      await expect(pageB.locator('.bp-row', { hasText: 'Acceptance and sign-off' })).toContainText('Two rounds of revisions are included');
      await expect(pageB.locator('.intelligent-edits')).not.toContainText(/book a wheel/i);

      // Finding 08: Answer one by one -> Platform offers real platform options, never "works well on phones and desktops"
      await pageB.getByRole('button', { name: 'Answer one by one', exact: true }).click();
      await expect(pageB.getByRole('heading', { name: /Do you prefer a platform/i })).toBeVisible();
      await expect(pageB.getByRole('group', { name: 'Tap one to use it' })).not.toContainText(/works well on phones and desktops/i);

      expect(mob.errors).toEqual([]);
    } finally {
      await mob.context.close();
    }
  });

  test('Browser Walkthrough 14 Dec (Findings 05, 09 & Check 06 browser recheck): Brief-row Undo syncs Client replies, From client reply attribution stays consistent, and invalid live answers stay pending', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Runs two isolated contexts against the live share server');
    test.setTimeout(90_000);

    const ownerEnv = await createIsolatedContext(browser, { viewport: { width: 1366, height: 830 } });
    const clientEnv = await createIsolatedContext(browser, { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const badClientEnv = await createIsolatedContext(browser, { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    try {
      const inputE = 'Build a website for a yoga instructor.';
      // 1. Valid two-profile session: 19 March 2027, ₹35,000, WordPress
      const ownerPage = await ownerEnv.context.newPage();
      await ownerPage.goto('/');
      await ownerPage.getByLabel('Client request').fill(inputE);
      await ownerPage.getByRole('button', { name: 'Review request', exact: true }).click();
      await ownerPage.getByRole('button', { name: 'Ask client', exact: true }).click();
      const shareDesk1 = ownerPage.getByRole('region', { name: 'Share with your client' });
      await shareDesk1.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
      await expect(shareDesk1.getByRole('status').first()).toContainText(/Synced live · v1/);
      const liveUrl1 = await ownerPage.evaluate(() => navigator.clipboard.readText());
      expect(liveUrl1).toContain('#live=');

      const clientPage = await clientEnv.context.newPage();
      await clientPage.goto(liveUrl1);
      const clientView1 = clientPage.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(clientView1).toBeVisible();
      await clientView1.locator('#client-custom-q-deadline').fill('19 March 2027');
      await clientView1.locator('#client-custom-q-budget').fill('₹35,000');
      await clientView1.locator('#client-custom-q-platform').fill('WordPress');
      await clientView1.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView1.locator('.live-client__receipt')).toContainText('Answers received');

      await expect(ownerPage.locator('#live-reply-review')).toBeVisible({ timeout: 10_000 });
      await ownerPage.locator('.stepper__btn', { hasText: 'Brief' }).click();
      await expect(ownerPage.locator('.bp-row', { hasText: 'Budget' })).toContainText('₹35,000');

      // Finding 09: Budget, Deadline, and Platform all show "From client reply" (not "Your answer")
      for (const label of ['Budget', 'Deadline', 'Platform or technology']) {
        const row = ownerPage.locator('.bp-row', { hasText: label });
        await expect(row).toContainText('From client reply');
        await expect(row.locator('.brief-tag', { hasText: 'Your answer' })).toHaveCount(0);
      }

      // Finding 05: Undo on Budget row updates Client replies ("2 applied", Budget "undone") while keeping Deadline & WordPress
      await ownerPage.locator('.bp-row', { hasText: 'Budget' }).getByRole('button', { name: /Undo/i }).click();
      await expect(ownerPage.locator('.bp-row', { hasText: 'Deadline' })).toContainText('19 March 2027');
      await expect(ownerPage.locator('.bp-row', { hasText: 'Platform or technology' })).toContainText('WordPress');
      await expect(ownerPage.locator('.live-inbox')).toContainText('2 applied');
      await expect(ownerPage.locator('.live-inbox li', { hasText: '₹35,000' })).toContainText(/undone/i);
      await expect(ownerPage.locator('.live-inbox li', { hasText: '₹35,000' }).getByRole('button', { name: 'Undo answer' })).toHaveCount(0);

      // 2. Check 06 recheck: fresh E -> submit "31 February", ",,,", "WordPress" -> only WordPress applies (1 applied · 2 to review)
      const ownerPage2 = await ownerEnv.context.newPage();
      await ownerPage2.goto('/');
      await ownerPage2.getByLabel('Client request').fill(inputE);
      await ownerPage2.getByRole('button', { name: 'Review request', exact: true }).click();
      await ownerPage2.getByRole('button', { name: 'Ask client', exact: true }).click();
      const shareDesk2 = ownerPage2.getByRole('region', { name: 'Share with your client' });
      await shareDesk2.getByRole('button', { name: 'Copy interactive link', exact: true }).click();
      await expect(shareDesk2.getByRole('status').first()).toContainText(/Synced live · v1/);
      const liveUrl2 = await ownerPage2.evaluate(() => navigator.clipboard.readText());

      const clientPage2 = await badClientEnv.context.newPage();
      await clientPage2.goto(liveUrl2);
      const clientView2 = clientPage2.getByRole('region', { name: 'Client scope confirmation view' });
      await expect(clientView2).toBeVisible();
      await clientView2.locator('#client-custom-q-deadline').fill('31 February');
      await clientView2.locator('#client-custom-q-budget').fill(',,,');
      await clientView2.locator('#client-custom-q-platform').fill('WordPress');
      await clientView2.getByRole('button', { name: 'Submit answers' }).click();
      await expect(clientView2.locator('.live-client__receipt')).toContainText('Answers received');

      await expect(ownerPage2.locator('.live-inbox')).toContainText(/1 applied\s*·\s*2 to review/i, { timeout: 10_000 });
      await ownerPage2.locator('.stepper__btn', { hasText: 'Brief' }).click();
      await expect(ownerPage2.locator('.bp-row', { hasText: 'Platform or technology' })).toContainText('WordPress');
      await expect(ownerPage2.locator('.bp-row', { hasText: 'Deadline' })).toHaveCount(0);
      await expect(ownerPage2.locator('.bp-row', { hasText: 'Budget' })).toHaveCount(0);

      expect(ownerEnv.errors).toEqual([]);
      expect(clientEnv.errors).toEqual([]);
      expect(badClientEnv.errors).toEqual([]);
    } finally {
      await ownerEnv.context.close();
      await clientEnv.context.close();
      await badClientEnv.context.close();
    }
  });
});
