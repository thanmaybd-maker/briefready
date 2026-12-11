import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

// R3 on the Improvement 1 screens: the "Ready to send" page (before and after a merge) and the reply review
// were not in the axe journey. The client-message preview is a scrollable region, so keyboard users must be
// able to reach it (axe scrollable-region-focusable, found in the judge pass on 11 Dec).
const REQUEST =
  'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. ' +
  'Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

async function axe(page: import('@playwright/test').Page, label: string) {
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`), `axe on ${label}`).toEqual([]);
}

test('Ready to send and the reply review have no axe violations, before and after a merge', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByLabel('Client request').fill(REQUEST);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
  await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
  while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: /Ask the client/i }).click();
    await page.waitForTimeout(260);
  }
  await expect(page.getByRole('heading', { name: 'Ready to send' })).toBeVisible();
  await axe(page, 'ready to send');

  // The preview itself can be reached and scrolled from the keyboard.
  const preview = page.locator('.send__preview');
  await preview.focus();
  await expect(preview).toBeFocused();

  await page.getByRole('button', { name: 'Copy message for the client' }).click();
  const sent = await page.evaluate(() => navigator.clipboard.readText());
  // Answer the budget question by its number, as a client would on WhatsApp.
  const n = sent.split(/\r?\n/).find((l) => /^\s*\d+[.)]\s/.test(l) && /budget/i.test(l));
  expect(n, 'the sent message asks about the budget').toBeTruthy();
  await page.getByRole('button', { name: 'Paste client reply' }).click();
  await page.getByLabel(/Paste the client's reply/i).fill(`${/^\s*(\d+)/.exec(n!)![1]}. 45k is final`);
  await page.getByRole('button', { name: 'Check reply' }).click();
  await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
  await axe(page, `reply review (${testInfo.project.name})`);
  await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
  await expect(page.getByRole('region', { name: 'Sent question status' })).toBeVisible();
  await axe(page, 'ready to send after the merge');
  expect(errors).toEqual([]);
});
