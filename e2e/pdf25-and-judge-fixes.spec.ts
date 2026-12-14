import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures';

async function reviewRequest(page: import('@playwright/test').Page, text: string, first = true) {
  if (!first) await page.getByRole('button', { name: 'Edit request', exact: true }).click();
  await page.getByLabel('Client request', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
}

async function goToAskStep(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /^Proceed: see what changed/i }).click();
  await page.getByRole('button', { name: /^Proceed:/i }).click();
}

async function downloadBriefMd(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Download \.md/i }).click(),
  ]);
  return readFile((await dl.path())!, 'utf8');
}

test.describe('25 Browser Findings, Step 3 Preview & Judge End-to-End Suite', () => {
  test('priority PDF engine cases (01, 02, 03, 04, 08, 10, 11) produce clean Markdown exports', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop Markdown export check');
    await page.goto('/');

    await reviewRequest(page, 'Build a website. One page only, with Home, About, Services, FAQ and Contact sections.', true);
    let md = await downloadBriefMd(page);
    expect(md).toContain('1 page (Home, About, Services, FAQ, Contact sections)');
    expect(md).not.toContain('[ ] Home page');

    await reviewRequest(page, 'Build a website in Webflow, not WordPress. Keep the current domain.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('**Platform or technology:** Webflow');
    expect(md).toContain('WordPress');
    expect(md).not.toContain('[ ] Keep the current domain');

    await reviewRequest(page, 'Build a website. Replace Mailchimp with Brevo. Keep Stripe.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('**Integrations:** Brevo; Stripe');
    expect(md).toContain('Replace Mailchimp with Brevo');

    await reviewRequest(page, 'We need a new website in English. Budget €3.500,00. Launch on 31 January 2027.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('**Budget:** €3.500,00');

    await reviewRequest(page, 'Build a website. The site must launch before 10 May 2027, not on 10 May.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('before 10 May 2027, not on 10 May');
    expect(md).not.toMatch(/Not included:.*10 May/i);

    await reviewRequest(page, 'Need an online store with a product catalog and cart. Checkout must be guest-only. No customer accounts.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('[ ] Guest checkout');
    expect(md).not.toContain('[ ] Online payments');

    await reviewRequest(page, 'Build a booking website. Customers must be able to reschedule but cannot cancel.', false);
    md = await downloadBriefMd(page);
    expect(md).toContain('[ ] Customers can reschedule');
    expect(md).toContain('[ ] Customers cannot cancel');
  });

  test('Case 16: Saved briefs drawer provides distinct accessible action names and Undo delete recovery', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop saved-briefs drawer check');
    await page.goto('/');

    await reviewRequest(page, 'Build a website for the theatre. Budget ₹25,000. Launch by 19 March 2027. Add a contact form.', true);
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await page.getByRole('button', { name: 'Save current brief', exact: true }).click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await reviewRequest(page, 'Build a website for our dentist. Budget ₹75,000. Add online booking.', false);
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await page.getByRole('button', { name: 'Save current brief', exact: true }).click();

    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    const openBtns = drawer.getByRole('button', { name: /^Open /i });
    const delBtns = drawer.getByRole('button', { name: /^Delete /i });
    expect(await openBtns.count()).toBe(2);
    expect(await openBtns.nth(0).getAttribute('aria-label')).not.toBe(await openBtns.nth(1).getAttribute('aria-label'));
    expect(await delBtns.nth(0).getAttribute('aria-label')).not.toBe(await delBtns.nth(1).getAttribute('aria-label'));

    await drawer.getByRole('button', { name: /Delete .*theatre/i }).click();
    await expect(drawer.getByRole('button', { name: /^Open /i })).toHaveCount(1);
    await drawer.getByRole('button', { name: 'Undo delete', exact: true }).click();
    await expect(drawer.getByRole('button', { name: /^Open /i })).toHaveCount(2);
  });

  test('Step 3 Preview all renders wrapping questions without header overlap or horizontal clipping on desktop and mobile', async ({ page }) => {
    await page.goto('/');
    await reviewRequest(page, 'Build a website for a restaurant with 4-5 pages, launch before Diwali, maybe a blog later, add online ordering with Google Maps embed, and no third-party scripts.', true);
    await goToAskStep(page);

    const region = page.getByRole('region', { name: 'Outgoing questions' });
    await expect(region).toBeVisible();

    const headLead = region.locator('.outgoing-preview__head > span');
    const toggleBtn = region.getByRole('button', { name: /Preview all/i });
    if ((await toggleBtn.getAttribute('aria-expanded')) !== 'true') await toggleBtn.click();
    const leadBox = await headLead.boundingBox();
    const btnBox = await toggleBtn.boundingBox();
    expect(leadBox).not.toBeNull();
    expect(btnBox).not.toBeNull();
    const overlaps =
      leadBox!.x < btnBox!.x + btnBox!.width &&
      leadBox!.x + leadBox!.width > btnBox!.x &&
      leadBox!.y < btnBox!.y + btnBox!.height &&
      leadBox!.y + leadBox!.height > btnBox!.y;
    expect(overlaps).toBe(false);

    const firstTextarea = region.getByRole('textbox').first();
    const boxMetrics = await firstTextarea.evaluate((el) => {
      const ta = el as HTMLTextAreaElement;
      return { tag: ta.tagName, height: ta.clientHeight, scrollW: ta.scrollWidth, clientW: ta.clientWidth };
    });
    expect(boxMetrics.tag).toBe('TEXTAREA');
    expect(boxMetrics.scrollW).toBeLessThanOrEqual(boxMetrics.clientW + 2);
  });

  test('Case 07 & Judge reply flow: inline client preview shows clean scope and judge paste updates brief cleanly', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop Step 3 client preview & reply paste check');
    await page.goto('/');
    await reviewRequest(page, 'Build a restaurant website. Budget 45k. Maybe online ordering. Customers pay via UPI. No online payments.', true);
    await goToAskStep(page);

    await page.getByRole('button', { name: 'Preview as client', exact: true }).click();
    const preview = page.getByRole('region', { name: 'Client scope confirmation view' });
    await expect(preview).toBeVisible();
    await expect(preview).not.toContainText('I filed this under');

    await page.getByRole('button', { name: 'Paste client reply', exact: true }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('Earlier 45k. Budget final final 75,000 rs\nBhai online ordering chahiye, razorpay lagao');
    await page.getByRole('button', { name: 'Check reply', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
    await expect(page.getByText('75,000', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Online ordering', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Razorpay', { exact: false }).first()).toBeVisible();
  });
});
