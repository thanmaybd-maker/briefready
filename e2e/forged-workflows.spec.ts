import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

test.describe('Phase B — Forged Weapon workflows, PWA share target & Accessibility', () => {
  test('PWA ?text= share target prefills composer, scrubs URL, AI Handoff menu copies SPEC.md cleanly, Print sheet & ScopeHistory render with 0 axe violations', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      window.open = (() => ({ closed: false } as Window)) as typeof window.open;
    });

    // 1. Android PWA share_target GET URL prefill & scrub
    const sharedText = 'Build a bakery site with a contact form and booking calendar. No blog.';
    await page.goto(`/?text=${encodeURIComponent(sharedText)}`);
    const composer = page.getByLabel('Client request');
    await expect(composer).toHaveValue(sharedText);
    expect(new URL(page.url()).searchParams.has('text')).toBe(false);

    // 2. Submit -> Your brief: before Finish review, exports stay hidden and print marks Working draft
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.locator('#main-workspace').getByText(/Gemini/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Open in AI/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: /Open in AI/i }).click();
    await page.getByRole('button', { name: 'Coding-agent SPEC.md' }).click();
    await page.getByRole('button', { name: /Open in ChatGPT/i }).click();
    const specClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(specClip).toContain('## Confirmed Launch Scope (Build First)');
    expect(specClip).toContain('DO NOT BUILD: Blog');

    // 3. Printable Sign-Off Sheet activates on Print / Save PDF & renders cleanly under @media print
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
      };
    });
    await page.getByRole('button', { name: 'Print / Save PDF' }).click();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-sheet')).toBeVisible();
    await expect(page.locator('.print-sheet')).toContainText('Confirmed Launch Scope');
    await expect(page.locator('.print-sheet')).toContainText('Blog');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

    // 4. Step 3 Ask client -> Paste client reply + Ctrl+Enter submit in ReplyPanel (Your brief stays clean without reply buttons)
    await expect(page.getByRole('button', { name: 'Paste client reply' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    const replyBox = page.getByLabel(/Paste the client's reply/i);
    await replyBox.fill('Thanks, let us proceed next week.');
    await replyBox.press('Control+Enter');
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).first().click();

    // 5. Open Full Editor -> move Booking and appointments to Later -> check ScopeHistory renders
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Checklist/i }).click();
    await page.getByRole('button', { name: /Move to later.*"Booking and appointments"/i }).click();
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.getByText('Scope change history')).toBeVisible();
    await page.locator('.scope-history__summary').click();
    await expect(page.locator('.scope-history')).toContainText('Booking and appointments');

    // Moving a scope item reopens review; re-finish review cleanly before final exports
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    // 6. Direct WhatsApp & Email handoff in Client questions tab
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    await expect(page.locator('.export-status')).toContainText('WhatsApp');
    await page.getByRole('button', { name: 'Email', exact: true }).click();
    await expect(page.locator('.export-status')).toContainText('Email');

    // 7. Zero Axe WCAG AA violations & 0 overflow on narrow 320px viewport
    if (testInfo.project.name === 'mobile') {
      await page.setViewportSize({ width: 320, height: 568 });
    }
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page })
      .disableRules(['color-contrast-enhanced'])
      .analyze();
    expect(axe.violations).toEqual([]);
  });
});
