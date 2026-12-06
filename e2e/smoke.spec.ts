import { expect, test } from '@playwright/test';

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

  const requests: { url: string; method: string; postData: string | null }[] = [];
  page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), postData: r.postData() }));

  const composer = page.getByLabel('Client request');
  await composer.fill('Build a website for our pottery studio. Include a workshop calendar. No online payments. Launch by 12 March.');
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

  const deliverableInput = page.locator('#brief-deliverable');
  await deliverableInput.fill('Pottery studio website');
  await page.getByRole('button', { name: 'Copy brief' }).click();
  await expect(page.locator('.export-status')).toContainText('Brief copied');

  const origin = new URL(page.url()).origin;
  // Allowed: font files, and one bodiless same-origin GET asking the local gateway whether a Gemini key
  // is set. With no key (this run), no request text may leave the tab: no POST, nothing cross-origin.
  const availabilityChecks = requests.filter((r) => r.url === `${origin}/api/refine` && r.method === 'GET' && r.postData === null);
  const nonFontOrExternal = requests.filter(
    (r) => !availabilityChecks.includes(r) &&
      (!r.url.startsWith(`${origin}/assets/`) || !/\.woff2?$/i.test(r.url) || r.method !== 'GET' || r.postData !== null),
  );
  expect(errors).toEqual([]);
  expect(availabilityChecks.length).toBeLessThanOrEqual(1);
  expect(nonFontOrExternal).toEqual([]);
});

test('on-device AI starts off, degrades cleanly when model download fails, supports Retry, and turns off back to rules', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  // Block Hugging Face downloads so offline / failure + Retry + Turn off are exercised deterministically.
  await page.route('**/*huggingface.co/**', (route) => route.abort('failed'));
  await page.route('**/*.hf.co/**', (route) => route.abort('failed'));

  await page.goto('/');
  await page.getByText('Local analysis options', { exact: true }).click();
  const toggle = page.getByRole('button', { name: 'Use local models', exact: true });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#ai-status-bar')).toHaveCount(0);

  // Enable on-device AI on empty screen -> downloads blocked -> graceful error status + Retry button.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const statusBar = page.locator('#ai-status-bar');
  await expect(statusBar).toBeVisible();
  await expect(statusBar).toContainText(/On-device AI unavailable/i, { timeout: 15_000 });

  // Retry must handle rejection cleanly (no unhandled rejection / pageerror).
  await statusBar.getByRole('button', { name: 'Retry' }).click();
  await expect(statusBar).toContainText(/On-device AI unavailable/i, { timeout: 15_000 });

  // Rules workflow still works cleanly while AI is unavailable.
  await page.getByLabel('Client request').fill('Build a 3-page website with a contact form.');
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
  await expect(page.locator('#brief-deliverable')).toHaveValue('Website');

  // Turn off returns cleanly to rules-only state.
  await statusBar.getByRole('button', { name: 'Turn off' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#ai-status-bar')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
