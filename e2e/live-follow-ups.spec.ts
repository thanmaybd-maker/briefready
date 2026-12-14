import { expect, test, type Page } from './fixtures';

async function openShareDesk(page: Page) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('Client request', { exact: true }).fill('Build a website for a yoga instructor.');
  await page.getByRole('checkbox', { name: 'Cloud refinement', exact: true }).first().uncheck();
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('button', { name: 'Ask client', exact: true }).click();
  return page.getByRole('region', { name: 'Share with your client' });
}

test('a receipt leads to the next questions on the same phone tab and ends in scope confirmation', async ({ page, browser }) => {
  test.setTimeout(45_000);
  const desk = await openShareDesk(page);
  await desk.getByRole('button', { name: 'Copy interactive link' }).click();
  await expect(desk.getByText(/Synced live · v1 /)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const phone = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } });
  try {
    const client = await phone.newPage();
    await client.goto(link);
    const start = await client.evaluate(() => performance.timeOrigin);
    await client.locator('#client-custom-q-deadline').fill('19 March 2027');
    await client.getByRole('button', { name: 'Submit answers' }).click();
    await expect(client.getByText('Please stay for a moment')).toBeVisible();
    await expect(client.getByText(/Next check in/)).toBeVisible();
    await expect(client.getByText(/Version 2 · \d+ questions to answer/)).toBeVisible({ timeout: 15_000 });
    await client.getByRole('button', { name: 'Go to questions' }).click();
    await expect(client.locator('#client-custom-q-deadline')).toHaveCount(0);
    await client.locator('#client-custom-q-budget').fill('₹25,000');
    await client.getByRole('button', { name: 'Submit answers' }).click();
    await expect(client.getByText('Answers received')).toBeVisible();
    await expect(desk.getByText(/Synced live · v3 /)).toBeVisible({ timeout: 10_000 });
    const checked = await page.locator('input[id^="outgoing-check"]:checked').evaluateAll(nodes => nodes.map(n => n.id));
    for (const id of checked) await page.locator(`[id="${id}"]`).uncheck();
    await expect(client.getByText(/No more questions/)).toBeVisible({ timeout: 12_000 });
    await client.getByRole('checkbox', { name: /I confirm this scope/ }).check();
    await client.getByRole('button', { name: 'Submit answers' }).click();
    await expect(client.getByText('Scope confirmed', { exact: true })).toBeVisible();
    await expect(client.getByRole('button', { name: 'Check now' })).toHaveCount(0);
    expect(client.url()).toBe(link);
    expect(await client.evaluate(() => performance.timeOrigin)).toBe(start);
  } finally {
    await phone.close();
  }
});

test('the large AI shortcut finishes review and offers four branded handoffs without automatically opening a service', async ({ page, context }) => {
  const desk = await openShareDesk(page);
  const shortcut = desk.getByRole('button', { name: 'Finish review & choose AI' });
  const brands = ['ChatGPT', 'Claude', 'Gemini', 'Grok'];
  const hosts = ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'grok.com'];
  await expect(desk.getByRole('button', { name: 'Copy as AI prompt' })).toHaveCount(0);
  await expect(shortcut.locator('svg[data-brand]')).toHaveCount(4);
  await shortcut.click();
  await expect(desk.getByRole('region', { name: 'Choose an AI assistant' })).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  await page.keyboard.press('Escape');
  const prompt = desk.getByRole('button', { name: 'Copy as AI prompt' });
  for (const control of [prompt, desk.getByRole('button', { name: 'Open in AI', exact: true })]) {
    expect(await control.locator('svg[data-brand]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-brand')))).toEqual(brands);
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(54);
  }
  await prompt.click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(clipboard).toContain('These issues are not resolved');
  const copied = await clipboard();
  // Stop outbound traffic before any external service receives the test prompt.
  await context.route('https://**/*', route => route.fulfill({ contentType: 'text/plain', body: 'Destination intercepted' }));
  for (const [index, brand] of brands.entries()) {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await desk.getByRole('button', { name: 'Open in AI', exact: true }).click();
    const opened = context.waitForEvent('page');
    await desk.getByRole('button', { name: new RegExp('Open in ' + brand) }).click();
    const tab = await opened;
    await tab.waitForLoadState('domcontentloaded');
    const url = new URL(tab.url());
    expect(url.hostname).toBe(hosts[index]);
    if (url.searchParams.has('q')) expect(url.searchParams.get('q')).toBe(copied.replaceAll('\r\n', '\n').trim());
    await tab.close();
    await page.bringToFront();
    await expect.poll(clipboard).toBe(copied);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
