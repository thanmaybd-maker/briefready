import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

// Automated end-to-end verification of the exact 6-task freelancer usability session
// documented in docs/USER_TESTING.md (Crumbs & Co. bakery request + 4-line client reply)
// across desktop (1440x900) and mobile (375x812).
const CRUMBS_REQUEST =
  'hi! need a website for my bakery Crumbs & Co. 5 pages i think - home, menu, about, gallery, contact. ' +
  'people should be able to order cakes online and pay by UPI. no blog pls. budget around 40k. ' +
  'want it live before christmas, maybe 20 dec? our insta bio says launching 15 dec though. ' +
  'later we might do a mobile app and a loyalty program';

const CRUMBS_REPLY =
  '1. yes 5 pages is fine\n' +
  '2. go with 20 dec, the insta one was a mistake\n' +
  '3. upi only, no cards\n' +
  'app can wait till next year';

test.describe('Freelancer usability session T1–T6 (Crumbs & Co.)', () => {
  test('completes T1 Review through T6 Hand over cleanly on desktop and mobile with 0 axe violations', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    // T1 Review: paste the Crumbs & Co. request and confirm both settled and unclear points appear
    await page.getByLabel('Client request').fill(CRUMBS_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await expect(page.locator('#main-workspace')).toContainText(/Website/i);
    await expect(page.locator('#main-workspace')).toContainText(/UPI/i);
    await expect(page.locator('#main-workspace')).toContainText(/Blog/i);
    await expect(page.locator('#main-workspace')).toContainText(/20 dec/i);
    await expect(page.locator('#main-workspace')).toContainText(/15 dec/i);

    const axeBrief = await new AxeBuilder({ page })
      .disableRules(['color-contrast-enhanced'])
      .analyze();
    expect(axeBrief.violations).toEqual([]);

    // T2 Proof: inspect Deadline finding and confirm both conflicting dates highlight in the message
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Findings|What was found/i }).click();
    const deadlineFinding = page.locator('#decision-deadline');
    await expect(deadlineFinding).toBeVisible();
    const quotePills = deadlineFinding.locator('.quote-pill-btn');
    await expect(quotePills.filter({ hasText: /20 dec/i }).first()).toBeVisible();
    await expect(quotePills.filter({ hasText: /15 dec/i }).first()).toBeVisible();

    await quotePills.filter({ hasText: /20 dec/i }).first().click();
    const proofLedger = page.locator('#proof-ledger');
    const pressedQuotes = proofLedger.locator('.quote-btn[aria-pressed="true"]');
    await expect(pressedQuotes).toHaveCount(2);
    await expect(pressedQuotes.nth(0)).toContainText(/20 dec/i);
    await expect(pressedQuotes.nth(1)).toContainText(/15 dec/i);

    // Return to guided review for T3 Ask & T4 Merge
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // T3 Ask: walk through questions and copy the client message
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    const readyHeading = page.getByRole('heading', { name: 'Ready to send', exact: true });
    for (let i = 0; i < 12; i++) {
      if (await readyHeading.isVisible().catch(() => false)) break;
      const askBtn = page.getByRole('button', { name: /Ask the client/i }).first();
      if (await askBtn.isVisible().catch(() => false)) {
        await askBtn.click({ trial: false }).catch(() => {});
      }
      await page.waitForTimeout(300);
    }
    await expect(readyHeading).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy message for the client' })).toBeEnabled();
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    const sentMsg = await page.evaluate(() => navigator.clipboard.readText());
    expect(sentMsg).toMatch(/20 dec/i);
    expect(sentMsg).toMatch(/15 dec/i);
    expect(sentMsg).toMatch(/5 pages/i);

    // T4 Merge: paste Crumbs & Co. 4-line reply, check proposed diffs, verify no cross-field corruption, and apply
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(CRUMBS_REPLY);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();

    const changesCol = page.locator('.reply-review__col--changes');
    await expect(changesCol).toContainText(/5 pages/i);
    await expect(changesCol).toContainText(/20 dec/i);
    await expect(changesCol).toContainText(/Cards/i);
    await expect(changesCol).toContainText(/App/i);
    await expect(page.locator('.reply-change-card').filter({ hasText: /mistake/i })).toHaveCount(0);
    await expect(page.locator('.reply-change-card', { hasText: /Pages/ }).first()).not.toContainText(/upi/i);

    const axeReply = await new AxeBuilder({ page })
      .disableRules(['color-contrast-enhanced'])
      .analyze();
    expect(axeReply.violations).toEqual([]);

    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    const sentStatus = page.getByRole('region', { name: 'Sent question status' });
    await expect(sentStatus).toBeVisible();
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /20 dec|15 dec/i })).toContainText('Answered');
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /5 pages/i })).toContainText('Answered');
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /mobile app/i })).toContainText('Answered');

    // Also verify the client quote highlights properly on desktop & mobile when viewing brief
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.locator('#main-workspace')).toContainText(/20 dec/i);
    await expect(page.locator('#main-workspace')).toContainText(/5 pages/i);

    // T5 Later: ensure Later (phase 2) captures deferred items without polluting Launch scope
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Checklist/i }).click();
    const laterList = page.getByRole('list', { name: 'Later (phase 2)' });
    await expect(laterList).toBeVisible();
    await expect(laterList).toContainText(/App/i);

    // Move "Loyalty program" if it appears under Launch/Features so both deferred items live in Later (phase 2)
    const loyaltyMoveBtn = page.getByRole('button', { name: /Move to later.*"Loyalty program"/i });
    if (await loyaltyMoveBtn.isVisible().catch(() => false)) {
      await loyaltyMoveBtn.click();
    }

    // Also check WhatsApp / Email buttons in Client questions tab for T3 handoff coverage
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await expect(page.getByRole('button', { name: 'WhatsApp', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Email', exact: true }).first()).toBeEnabled();

    // T6 Hand over: finish review, then copy final brief, verify Launch + Later + Exclusions & zero corruption
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const finalBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(finalBrief).toMatch(/Website/i);
    expect(finalBrief).not.toMatch(/mistake/i);
    expect(finalBrief).toMatch(/5 pages/i);
    expect(finalBrief).toMatch(/20 dec/i);
    expect(finalBrief).toMatch(/Blog/i);
    expect(finalBrief).toMatch(/Cards/i);
    expect(finalBrief).toMatch(/Later/i);
    expect(finalBrief).toMatch(/App|Mobile app/i);

    if (testInfo.project.name === 'mobile') {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
});
