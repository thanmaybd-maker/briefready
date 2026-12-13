import { expect, test } from './fixtures';

// Exactly as the motion brief writes it: the line breaks fall mid-sentence, as when a client pastes from mail.
const pottery = 'Build a website for our pottery studio. Visitors must be able to\nreserve a wheel for two hours. No online payments. Maybe add a glaze\ngallery later. Our flyer says launch on 12 March; the owner says\nlaunch on 19 March.';

test('fresh judge request traces both dates and copies the last edit', async ({ page, context }, testInfo) => {
  await page.setViewportSize(testInfo.project.name === 'mobile' ? { width: 375, height: 812 } : { width: 1352, height: 636 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
  await page.getByLabel('Client request').fill(pottery);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await expect(page.locator('#brief-heading')).toBeFocused();
  // The brief itself must carry the reservation; the original-request panel always shows the words.
  await expect(page.locator('#brief-features')).toHaveValue(/reserve a wheel for two hours/i);
  await expect(page.locator('#brief-section')).not.toContainText('Visitors must be able to”');
  await page.getByRole('tab', { name: /Findings/ }).click();
  const filter = page.getByRole('button', { name: /^Unclear \(/ });
  await filter.click();
  const origin = page.locator('#decision-deadline .quote-pill-btn').filter({ hasText: '19 March' });
  await origin.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#proof-ledger .quote-btn:focus')).toContainText('19 March');
  const navigation = page.getByRole('group', { name: 'Cited quotes' });
  await navigation.getByRole('button', { name: 'Quote 1 of 2' }).click();
  await expect(page.locator('#proof-ledger .quote-btn:focus')).toContainText('12 March');
  await page.getByRole('button', { name: 'Back to finding' }).click();
  await expect(origin).toBeFocused();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: /^Brief\b/ }).click();
  await page.getByLabel('Deliverable', { exact: true }).fill('Pottery studio site with wheel reservations');
  await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Pottery studio site with wheel reservations');
});

test('the example protects typed text and the zero findings filter keeps focus', async ({ page }) => {
  await page.goto('/');
  await page.setViewportSize({ width: 320, height: 812 });
  await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
  const input = page.getByLabel('Client request');
  await input.fill('Build a brochure.');
  await page.getByRole('button', { name: 'Try this request' }).click();
  await expect(input).toHaveValue('Build a brochure.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await input.press('End');
  await input.press('Enter');
  await expect(input).toHaveValue('Build a brochure.\n');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await page.getByRole('tab', { name: /Findings/ }).click();
  const unclear = page.getByRole('button', { name: 'Unclear (0)' });
  await unclear.click();
  await expect(unclear).toBeFocused();
  await expect(page.getByText('No unclear findings in this review.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all findings' }).click();
  await expect(page.getByRole('button', { name: /^All \(/ })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test.describe('compulsory local models in the editor', () => {
  test.use({ localAi: true });

  test('a slow, failing local check never overwrites what the person typed', async ({ page }) => {
    await page.addInitScript(() => {
      class TestWorker extends EventTarget {
        postMessage(message: { type: string; requestId?: number }) {
          if (message.type === 'dispose') return;
          this.dispatchEvent(new MessageEvent('message', { data: {
            type: 'progress', requestId: message.requestId,
            event: { stage: 'router', status: 'Downloading semantic router...', progress: 42 },
          } }));
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: {
            type: 'error', requestId: message.requestId, message: 'Test model unavailable',
          } })), 700);
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: TestWorker });
    });
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a brochure.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByLabel('Deliverable', { exact: true }).fill('Edited brochure');
    await page.waitForTimeout(1000);
    await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue('Edited brochure');
    // The review workspace itself shows nothing broken; only the masthead's AI status panel logs model failures.
    await expect(page.locator('#main-workspace').getByText(/Test model unavailable/)).toHaveCount(0);
  });

  test('a late result from an older review cannot replace the newer one', async ({ page }) => {
    await page.addInitScript(() => {
      class TestWorker extends EventTarget {
        postMessage(message: { type: string; requestId: number; review: { request: string; findings: unknown[] } }) {
          if (message.type === 'warmup') {
            setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ready' } })), 10);
            return;
          }
          if (message.type !== 'enhance') return;
          const first = /brochure/.test(message.review.request);
          setTimeout(() => {
            const r = message.review;
            const marker = first ? 'Stale brochure extra' : 'Fresh website extra';
            const q = first ? 'brochure' : 'contact form';
            const s = r.request.indexOf(q);
            const extra = { id: 'ai-x', decision: 'features', kind: 'item', label: 'unclear', value: marker, spans: [{ doc: 'request', start: s, end: s + q.length, text: q }], reason: 'Found by the local check.', source: 'ai' };
            if (first) document.documentElement.dataset.lateWorkerSeen = 'true';
            this.dispatchEvent(new MessageEvent('message', { data: {
              type: 'result', requestId: message.requestId, review: { ...r, findings: [...r.findings, extra] },
              bundle: { timingsMs: { total: 12 }, memoryProfile: 'compact' },
            } }));
          }, first ? 1500 : 30);
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: TestWorker });
    });
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a brochure.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    await page.getByLabel('Client request').fill('Build a website with a contact form.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-late-worker-seen', 'true', { timeout: 5000 });
    await expect(page.getByText('Stale brochure extra')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue('Website');
  });
});

test('forced colors and reduced motion preserve an exact repeated-date trace', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.goto('/');
  const repeated = 'Our old flyer had 19 March for reference only. Build a website. Launch by 12 March. Actually launch by 19 March.';
  await page.getByLabel('Client request').fill(repeated);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await page.getByRole('tab', { name: /Findings/ }).click();
  const origin = page.locator('#decision-deadline .quote-pill-btn').filter({ hasText: '19 March' }).last();
  await origin.click();
  const quote = page.locator('#proof-ledger .quote-btn:focus');
  await expect(quote).toHaveAttribute('data-quote-start', String(repeated.lastIndexOf('19 March')));
  await expect(quote).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Back to finding' })).toBeVisible();
});

test('composer and example reflow with doubled content zoom', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/');
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  expect(await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    width: document.documentElement.clientWidth,
  }))).toEqual(expect.objectContaining({ content: expect.any(Number), width: expect.any(Number) }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Review request', exact: true })).toBeVisible();
});

