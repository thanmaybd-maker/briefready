import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';

const HOMESTAY_REQUEST =
  'Need a 4-page website for our homestay in Coorg with room photos and WhatsApp booking button. Maybe add a blog in phase 2. No online payments. Budget around 30k, need it soon.';

async function auditScreen(page: Page, testInfo: TestInfo, stepName: string, checkAxe = false) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${testInfo.project.name} ${stepName}: horizontal overflow (${overflow.scrollWidth} > ${overflow.innerWidth})`,
  ).toBeLessThanOrEqual(overflow.innerWidth);

  if (checkAxe) {
    await page.waitForTimeout(250);
    const axeResult = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
    expect(
      axeResult.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
      `axe on ${testInfo.project.name} ${stepName}`,
    ).toEqual([]);
  }

  const auditDir = process.env.B7_AUDIT_DIR;
  if (auditDir) {
    mkdirSync(auditDir, { recursive: true });
    await page.screenshot({
      path: join(auditDir, `${testInfo.project.name}-${stepName}.png`),
      fullPage: true,
    });
  }
}

test.describe('B7 — Complete unaided judge path at 1440px and 375px', () => {
  test('walks opening -> review -> guide -> changes -> ready to send -> example reply -> apply -> brief copy -> full editor cleanly', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(60_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await auditScreen(page, testInfo, '00-opening', true);

    // 1. Paste realistic request and review
    await page.getByLabel('Client request').fill(HOMESTAY_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open in AI', exact: true })).toHaveCount(0);
    await auditScreen(page, testInfo, '01-brief', true);

    // 2. Answer one open point via Answer one by one, then skip remaining points and proceed through Changes -> Ready to send
    await page.getByRole('button', { name: 'Answer one by one' }).click();
    await expect(page.locator('#guide-answer')).toBeVisible();
    await page.locator('#guide-answer').fill('Only the essentials at launch; extras in a second phase');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await auditScreen(page, testInfo, '02-guide-next', false);

    while (await page.getByRole('button', { name: 'Not sure, skip for now' }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Not sure, skip for now' }).click();
    }

    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();
    await auditScreen(page, testInfo, '03-changes', false);

    const proceedToQuestions = page.getByRole('button', { name: /^Proceed: \d+ client question/ });
    if (await proceedToQuestions.isVisible().catch(() => false)) {
      await proceedToQuestions.click();
      while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
        await page.getByRole('button', { name: /Ask the client/i }).click();
        await page.waitForTimeout(320);
      }
    }

    await expect(page.getByRole('heading', { name: 'Ready to send', exact: true })).toBeVisible();
    await expect(page.locator('.ask__foot').getByRole('button', { name: 'Paste client reply' })).toBeVisible();
    await expect(page.locator('#ask-add-question')).toHaveAttribute('placeholder', 'Add a custom question…');
    await expect(page.getByRole('button', { name: 'Open in AI' })).toHaveCount(0);
    await auditScreen(page, testInfo, '04-ready-to-send', true);

    // 3. Copy message -> Paste client reply -> Try an example reply -> Check reply -> Apply
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    const sentMsg = await page.evaluate(() => navigator.clipboard.readText());
    expect(sentMsg.trim().length).toBeGreaterThan(20);

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    const tryExample = page.getByRole('button', { name: 'Try an example reply' });
    await expect(tryExample).toBeVisible();
    await tryExample.click();
    await expect(page.getByText('Example reply, not from your client')).toBeVisible();
    await auditScreen(page, testInfo, '05-reply-panel', true);

    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
    await auditScreen(page, testInfo, '06-reply-review', true);

    const applyBtn = page.getByRole('button', { name: /Apply \d+ changes?/i });
    await expect(applyBtn).toBeVisible();
    await applyBtn.click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    const sentStatus = page.getByRole('region', { name: 'Sent question status' });
    await expect(sentStatus).toBeVisible();
    await expect(sentStatus.getByText('Answered', { exact: true }).first()).toBeVisible();
    await auditScreen(page, testInfo, '07-after-apply', true);

    // Check "Review N remaining question(s)" if any still open remain
    const reviewRemaining = page.getByRole('button', { name: /Review \d+ remaining questions?/i });
    if (await reviewRemaining.isVisible().catch(() => false)) {
      await reviewRemaining.click();
      while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
        await page.getByRole('button', { name: /Ask the client/i }).click();
        await page.waitForTimeout(320);
      }
      await expect(page.getByRole('heading', { name: 'Ready to send', exact: true })).toBeVisible();
    }

    // 4. Return to Brief, finish review, verify equal mobile button widths, and copy brief
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    if (testInfo.project.name === 'mobile') {
      const copyBriefBox = await page.getByRole('button', { name: 'Copy brief' }).boundingBox();
      const openAiBox = await page.getByRole('button', { name: 'Open in AI' }).boundingBox();
      expect(copyBriefBox && openAiBox).toBeTruthy();
      expect(Math.abs(openAiBox!.width - copyBriefBox!.width)).toBeLessThanOrEqual(2);
    }
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const briefClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(briefClip).toContain('Only the essentials at launch; extras in a second phase');
    expect(briefClip).toMatch(/Online payments/i);
    await auditScreen(page, testInfo, '08-final-brief', false);

    // 5. Open Full Editor and audit all 4 tabs for overflow and clean switching
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();
    await auditScreen(page, testInfo, '09-editor-brief', false);

    await page.getByRole('tab', { name: /Checklist/i }).click();
    await auditScreen(page, testInfo, '10-editor-checklist', false);

    await page.getByRole('tab', { name: /Client questions/i }).click();
    if (testInfo.project.name === 'mobile') {
      const clippedQuestions = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLTextAreaElement>('.question-row textarea'))
          .filter((el) => el.scrollHeight > el.clientHeight + 2)
          .map((el) => ({ id: el.id, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight })),
      );
      expect(clippedQuestions).toEqual([]);
    }
    await auditScreen(page, testInfo, '11-editor-questions', false);

    await page.getByRole('tab', { name: /Findings|What was found/i }).click();
    await auditScreen(page, testInfo, '12-editor-findings', false);
  });

  test('Optional B11: surfaces implied conflicts on Your brief with both quotes and clear Findings tags', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await page
      .getByLabel('Client request')
      .fill('Build a store where customers can see their past orders, but nobody should have to create an account or log in.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    const conflictsSection = page.locator('.brief-conflicts');
    await expect(page.getByRole('heading', { name: 'Conflicts to resolve' })).toBeVisible();
    await expect(conflictsSection.getByText('Implied conflict')).toBeVisible();
    await expect(conflictsSection).toContainText(/see their past orders/i);
    await expect(conflictsSection).toContainText(/create an account/i);
    await auditScreen(page, testInfo, '13-conflicts-brief', true);

    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Findings|What was found/i }).click();
    const findingsSection = page.locator('#findings-section');
    await expect(findingsSection.getByText('Implied conflict')).toBeVisible();
    await auditScreen(page, testInfo, '14-conflicts-findings', false);
  });
});
