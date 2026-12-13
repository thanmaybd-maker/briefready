import { expect, test, type Page } from './fixtures';

/**
 * Readiness on entry: the masthead says what really works, the checks never block the workflow, and
 * no client text is sent to check readiness.
 */
const checks = (list: { name: string; model?: string; state: string; ms?: number }[]) =>
  JSON.stringify({ available: true, providers: ['gemini', 'groq', 'openrouter'], checks: list, checkedAt: '2026-12-08T05:00:00Z', cached: false });

async function routeCheck(page: Page, body: string, delayMs = 0, seen?: string[]) {
  await page.route(/\/api\/refine(\?.*)?$/, async (route) => {
    const req = route.request();
    if (req.method() === 'GET' && req.url().includes('check=1')) {
      seen?.push(req.url());
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    return route.fallback();
  });
}

async function open(page: Page) {
  await page.locator('.ai-status__summary').click();
  return page.locator('.ai-status__panel');
}

test.describe('AI readiness on entry', () => {
  test('every provider is reported by its real state, and problems are named', async ({ page }) => {
    await routeCheck(page, checks([
      { name: 'gemini', model: 'gemini-3.5-flash-lite', state: 'ready', ms: 820 },
      { name: 'gemini-fallback', model: 'gemini-flash-latest', state: 'quota', ms: 300 },
      { name: 'groq', model: 'openai/gpt-oss-120b', state: 'auth', ms: 200 },
      { name: 'openrouter', state: 'not-configured' },
    ]));
    await page.goto('/');
    await expect(page.locator('.ai-status__label')).toHaveText('AI: check status', { timeout: 10_000 });
    const panel = await open(page);
    await expect(panel).toContainText('BriefReady rules');
    await expect(panel.locator('.ai-status__row', { hasText: 'Gemini' }).first()).toContainText('Ready');
    await expect(panel.locator('.ai-status__row', { hasText: 'second model' })).toContainText('Quota busy');
    await expect(panel.locator('.ai-status__row', { hasText: 'Groq' })).toContainText('Key rejected');
    await expect(panel.locator('.ai-status__row', { hasText: 'OpenRouter' })).toContainText('Not set up');
    await expect(panel).toContainText('Off in this browser');
  });

  test('an older gateway that only lists keys is shown as not yet proven, never as ready', async ({ page }) => {
    await routeCheck(page, JSON.stringify({ available: true, providers: ['gemini', 'groq'] }));
    await page.goto('/');
    const panel = await open(page);
    await expect(panel.locator('.ai-status__row', { hasText: /^GeminiKey set/ })).toContainText('not yet proven', { timeout: 10_000 });
    await expect(panel.locator('.ai-status__row', { hasText: 'OpenRouter' })).toContainText('Not set up');
  });

  test('checking never blocks typing or a review, and sends no client text', async ({ page }) => {
    const seen: string[] = [];
    const posts: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/refine') && r.method() === 'POST') posts.push(r.postData() ?? ''); });
    await routeCheck(page, checks([{ name: 'gemini', state: 'ready' }, { name: 'groq', state: 'not-configured' }, { name: 'openrouter', state: 'not-configured' }]), 8_000, seen);
    await page.goto('/');
    await expect(page.locator('.ai-status__label')).toHaveText('Checking AI…');
    await page.getByLabel('Client request').fill('Build a 3-page website for my bakery with a contact form. Budget ₹40,000.');
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief' })).toBeVisible();
    await expect(page.locator('.ai-status__label')).toHaveText('Checking AI…');
    await expect(page.locator('.ai-status__label')).toHaveText('AI: check status', { timeout: 15_000 });
    expect(seen.length).toBe(1);
    for (const u of seen) expect(u).not.toContain('bakery');
  });

  test('with no cloud AI and no on-device models it says the rules work on their own', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.ai-status__label')).toHaveText('Rules only', { timeout: 10_000 });
    const panel = await open(page);
    await expect(panel.locator('.ai-status__row', { hasText: 'BriefReady rules' })).toContainText('Ready');
  });
});

test.describe('AI readiness with the on-device models', () => {
  test.use({ localAi: true });

  test('the self-test result of each model is shown', async ({ page }) => {
    await page.addInitScript(() => {
      class CheckedWorker extends EventTarget {
        postMessage(msg: { type: string; requestId?: number; canary?: { request: string } }) {
          if (msg.type !== 'warmup') return;
          const report = {
            profile: 'warm', totalMs: 900,
            checks: [
              { stage: 'router', model: 'Xenova/all-MiniLM-L6-v2', state: 'ready', ms: 25 },
              { stage: 'nli', model: 'Xenova/nli-deberta-v3-xsmall', state: 'ready', ms: 80 },
              { stage: 'qa', model: 'onnx-community/roberta-base-squad2-ONNX', state: 'failed', ms: 40, detail: 'Could not download model files' },
            ],
          };
          (window as Window & { __canary?: string }).__canary = msg.canary?.request ?? '';
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ready', report } })), 50);
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: CheckedWorker });
    });
    await page.goto('/');
    const panel = await open(page);
    await expect(panel.locator('.ai-status__row', { hasText: 'Topic model' })).toContainText('Ready', { timeout: 10_000 });
    await expect(panel.locator('.ai-status__row', { hasText: 'Wording model' })).toContainText('Ready');
    await expect(panel.locator('.ai-status__row', { hasText: 'Answer model' })).toContainText('Failed: Could not download model files');
    // The self-test input is BriefReady's own sample, not anything the person typed.
    expect(await page.evaluate(() => (window as Window & { __canary?: string }).__canary)).toBe('Build a modern website quickly for a small bakery. No online shop.');
  });

  test('typing before the check starts (or a restored brief) still ends with every model proved, never "Could not start"', async ({ page }) => {
    await page.addInitScript(() => {
      // Answers one command at a time, in order, like the real worker: a plain preload gets no report.
      class SerialWorker extends EventTarget {
        private queue = Promise.resolve();
        postMessage(msg: { type: string; canary?: unknown }) {
          if (msg.type !== 'warmup') return;
          this.queue = this.queue.then(() => new Promise<void>((done) => setTimeout(() => {
            const report = { profile: 'warm', totalMs: 300, checks: ['router', 'nli', 'qa'].map((stage) => ({ stage, model: stage, state: 'ready', ms: 10 })) };
            this.dispatchEvent(new MessageEvent('message', { data: msg.canary ? { type: 'ready', report } : { type: 'ready' } }));
            done();
          }, 400)));
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: SerialWorker });
    });
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a website for my bakery.');
    const panel = await open(page);
    for (const name of ['Topic model', 'Wording model', 'Answer model']) {
      await expect(panel.locator('.ai-status__row', { hasText: name })).toContainText('Ready', { timeout: 10_000 });
    }
    await expect(panel).not.toContainText('Could not start');
  });
});
