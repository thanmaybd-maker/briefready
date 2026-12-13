import { expect, isAllowedFaviconRequest, test } from './fixtures';

test('loads under CSP with no console errors and sends no request text across full paste -> review -> edit -> copy flow', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  const requests: { url: string; method: string; postData: string | null; resourceType: string }[] = [];
  page.on('request', (r) =>
    requests.push({ url: r.url(), method: r.method(), postData: r.postData(), resourceType: r.resourceType() }),
  );

  const composer = page.getByLabel('Client request');
  await composer.fill('Build a website for our pottery studio. Include a workshop calendar. No online payments. Launch by 12 March.');
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

  const deliverableInput = page.locator('#brief-deliverable');
  await deliverableInput.fill('Pottery studio website');
  await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await page.getByRole('button', { name: 'Copy brief' }).click();
  await expect(page.locator('.export-status')).toContainText('Brief copied');

  const origin = new URL(page.url()).origin;
  // Allowed: font files, one bodiless same-origin GET asking the local gateway whether a Gemini key is
  // set, and the bodiless readiness check (?check=1) that starts on a timer on entry. With no key (this
  // run), no request text may leave the tab: no POST, nothing cross-origin.
  const availabilityChecks = requests.filter((r) => r.url === `${origin}/api/refine` && r.method === 'GET' && r.postData === null);
  const readinessChecks = requests.filter((r) => r.url === `${origin}/api/refine?check=1` && r.method === 'GET' && r.postData === null);
  // Chrome fetches the tab icon asynchronously on some builds; ignore bodiless same-origin favicon GETs.
  const faviconChecks = requests.filter((r) => isAllowedFaviconRequest(r, origin));
  const nonFontOrExternal = requests.filter(
    (r) => !availabilityChecks.includes(r) && !readinessChecks.includes(r) && !faviconChecks.includes(r) &&
      (!r.url.startsWith(`${origin}/assets/`) || !/\.woff2?$/i.test(r.url) || r.method !== 'GET' || r.postData !== null),
  );
  expect(errors).toEqual([]);
  expect(availabilityChecks.length).toBeLessThanOrEqual(1);
  expect(readinessChecks.length).toBeLessThanOrEqual(3);
  expect(nonFontOrExternal).toEqual([]);
});

test.describe('compulsory local models', () => {
  test.use({ localAi: true });

  test('a failed model download is invisible: the rules review works and nothing errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    // A worker whose model files cannot download (offline, blocked CDN): every request fails.
    await page.addInitScript(() => {
      class FailingWorker extends EventTarget {
        postMessage(msg: { type: string; requestId?: number }) {
          if (msg.type === 'dispose') return;
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: {
            type: 'error', requestId: msg.requestId, message: 'Could not download model files',
          } })), 30);
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: FailingWorker });
    });
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a 3-page website with a contact form.');
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief' })).toBeVisible();
    await expect(page.locator('.bp-row', { hasText: 'Deliverable' })).toContainText('Website');
    await expect(page.getByText('Checking for anything missed', { exact: false })).toHaveCount(0);
    // The model download failure itself stays out of the workspace; only AI status in the masthead reports it.
    await expect(page.locator('#main-workspace')).not.toContainText('Could not download model files');
    await expect(page.locator('#main-workspace')).not.toContainText(/\berror\b/i);
    await page.locator('.ai-status__summary').click();
    await expect(page.locator('.ai-status__panel')).toContainText('Could not download model files');
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.locator('#brief-deliverable')).toHaveValue('Website');
    expect(pageErrors).toEqual([]);
  });
});

test('shared console-error guard catches unexpected console.error', async ({ page }) => {
  test.fail(true, 'The shared fixture guard must fail this test when console.error is logged.');
  await page.goto('/');
  await page.evaluate(() => console.error('forced-test-error'));
});
