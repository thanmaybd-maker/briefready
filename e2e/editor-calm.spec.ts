import { expect, test, type Page } from './fixtures';

test.use({ allowedConsoleErrors: [/^Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/] });

/**
 * The Full Editor in four calm steps (owner's acceptance, 9 Dec): Brief holds the 12 scoping decisions and
 * no checklist rows, Checklist holds the checklist, and on every step the forward action is the one
 * highlighted, centred button in the brand vermilion, with going back as a quiet text button.
 */

const BRIEF =
  'Hi! I run a small bakery in Mysore, Sweet Crumbs. Need a website before Diwali (around 25 Oct) so people can see our menu and order cakes on WhatsApp. Pages: home, menu, about us, contact. Modern look please. Budget is tight, maybe around 40k. No blog. My nephew will send the photos.';

async function openEditor(page: Page) {
  await page.route('**/api/refine**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await page.getByLabel('Client request').fill(BRIEF);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.locator('#panel-brief')).toBeVisible();
}

/** The forward button's centre against its step bar's centre, and its colours. */
async function forwardButton(page: Page, panel: string) {
  // Measure the resting colour: move the pointer off and let the hover transition finish.
  await page.mouse.move(1, 1);
  await expect(page.locator(`${panel} .editor-step-nav__next-btn`)).toHaveCSS('background-color', 'rgb(204, 59, 26)');
  return page.locator(`${panel} .editor-step-nav`).evaluate((nav) => {
    const btn = nav.querySelector<HTMLElement>('.editor-step-nav__next-btn')!;
    const n = nav.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const cs = getComputedStyle(btn);
    return {
      label: btn.textContent?.trim() ?? '',
      offset: Math.abs(b.left + b.width / 2 - (n.left + n.width / 2)),
      bg: cs.backgroundColor,
      fg: cs.color,
    };
  });
}

test('four steps: Brief holds the 12 decisions, Checklist holds the checklist', async ({ page }) => {
  await openEditor(page);
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  await expect(tabs.nth(0)).toHaveAccessibleName(/^Brief, \d+ of 12 settled$/);
  await expect(tabs.nth(1)).toHaveAccessibleName(/^Checklist, \d+ items?$/);
  await expect(tabs.nth(2)).toHaveAccessibleName(/^Client questions, \d+ to send$/);
  await expect(tabs.nth(3)).toHaveAccessibleName(/^Findings, \d+ findings?$/);

  const brief = page.locator('#panel-brief');
  await expect(brief.getByRole('heading', { name: 'Scoping decisions' })).toBeVisible();
  // Every decision is in the Brief step: settled ones as editable fields, the rest under Still open.
  const settled = await brief.locator('.brief-field').count();
  const open = await brief.locator('.open-field-row').count();
  expect(settled + open).toBe(12);
  await expect(brief.locator('#checklist-section')).toHaveCount(0);
  await expect(brief.locator('.checklist-row')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Checklist/ }).click();
  const checklist = page.locator('#panel-checklist');
  await expect(checklist.getByRole('heading', { name: 'Checklist' })).toBeVisible();
  await expect(checklist.getByRole('list', { name: 'Deliverables' })).toBeVisible();
  // "No blog." is an exclusion: it sits under Not included, never as a deliverable to build.
  await expect(checklist.getByRole('list', { name: 'Not included' }).locator('[id^="excl-text-"]').first()).toHaveValue(/blog/i);
  const deliverables = await checklist
    .getByRole('list', { name: 'Deliverables' })
    .getByRole('textbox')
    .evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value));
  expect(deliverables.length).toBeGreaterThan(0);
  expect(deliverables.filter((v) => /\bblog\b/i.test(v))).toEqual([]);
});

test('the forward button is centred and highlighted on every step, and walks to the finish', async ({ page }) => {
  await openEditor(page);
  const steps: [string, RegExp, string][] = [
    ['#panel-brief', /Next: Checklist/, '#panel-checklist'],
    ['#panel-checklist', /Next: Client questions/, '#panel-questions'],
    ['#panel-questions', /Next: Findings/, '#panel-findings'],
  ];
  for (const [panel, name, nextPanel] of steps) {
    const info = await forwardButton(page, panel);
    expect(info.label).toMatch(name);
    expect(info.offset).toBeLessThanOrEqual(2);
    expect(info.bg).toBe('rgb(204, 59, 26)');
    expect(info.fg).toBe('rgb(255, 255, 255)');
    await page.locator(panel).getByRole('button', { name }).click();
    await expect(page.locator(nextPanel)).toBeVisible();
  }
  const finish = await forwardButton(page, '#panel-findings');
  expect(finish.label).toMatch(/Finish review/);
  expect(finish.offset).toBeLessThanOrEqual(2);
  expect(finish.bg).toBe('rgb(204, 59, 26)');

  // Back is a quiet text button that returns one step.
  await page.locator('#panel-findings').getByRole('button', { name: 'Back to client questions' }).click();
  await expect(page.locator('#panel-questions')).toBeVisible();
  await page.locator('#panel-questions').getByRole('button', { name: 'Back to checklist' }).click();
  await expect(page.locator('#panel-checklist')).toBeVisible();
  await page.locator('#panel-checklist').getByRole('button', { name: 'Back to brief' }).click();
  await expect(page.locator('#panel-brief')).toBeVisible();
});

test('the forward button has a visible keyboard focus ring', async ({ page }) => {
  await openEditor(page);
  const next = page.locator('#panel-brief').getByRole('button', { name: /Next: Checklist/ });
  await next.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  const outline = await next.evaluate((el) => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth);
  expect(outline).toMatch(/^solid [1-9]/);
});

test('Needs your review is one line until opened, and the Brief step stays calm', async ({ page }) => {
  await openEditor(page);
  const box = page.locator('#needs-review-section');
  await expect(box.getByRole('heading', { name: /Needs your review \(\d+\)/ })).toBeVisible();
  const toggle = box.getByRole('button', { name: 'Review' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(box.getByLabel('What does this mean?')).toHaveCount(0);
  await toggle.click();
  await expect(box.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
  await expect(box.getByLabel('What does this mean?').first()).toBeVisible();

  const controls = await page.locator('#panel-brief').locator('button, input, textarea, select, a[href]').count();
  expect(controls).toBeLessThanOrEqual(45);
});

test('no sideways scroll on the Brief and Checklist steps at phone, tablet and desktop widths', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Sets each width itself');
  await openEditor(page);
  for (const width of [320, 375, 768, 1024, 1352, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of [/^Brief/, /^Checklist/]) {
      await page.getByRole('tab', { name: tab }).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `width ${width}`).toBeLessThanOrEqual(0);
    }
    const tabsFit = await page.locator('.results-tablist').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(tabsFit, `tabs fit at ${width}`).toBe(true);
  }
});

test('edited checklist rows wrap without collapsing at 375px and Brief heads have zero horizontal overflow', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Sets mobile and desktop sizes itself');
  await openEditor(page);
  const ledgerOverflow = await page.locator('#proof-ledger').evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(ledgerOverflow).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 375, height: 812 });
  const headOverflow = await page.evaluate(() =>
    Math.max(0, ...[...document.querySelectorAll('.brief-field__head')].map((el) => el.scrollWidth - el.clientWidth)),
  );
  expect(headOverflow).toBe(0);

  await page.getByRole('button', { name: /Next: Checklist/ }).click();
  const rowInput = page.locator('#panel-checklist .checklist-row__input').first();
  await rowInput.fill('WhatsApp or chat button with instant mobile menu link and fast performance check');
  const box = await rowInput.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(200);
  expect(box!.height).toBeLessThan(220);
});
