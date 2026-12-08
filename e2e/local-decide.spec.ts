import { expect, test, type Page } from './fixtures';

/**
 * "Let AI decide" with the gateway cut on a page whose on-device models are loaded: the models choose for
 * the points they can, the rules answer the rest, and every label says which one chose. A stand-in worker
 * answers here (it picks each point's last option, so a model choice is visible); the real models run the
 * same path in gates/overnight/local-decide-browser.mjs.
 */
test.use({ localAi: true });

const requestText = 'Hi, I run a small bakery in Mysore. Need a simple website asap before Diwali. Modern look please. Budget is tight.';

async function fakeWorker(page: Page, decide: 'pick-last' | 'fail') {
  await page.addInitScript((mode) => {
    const w = window as Window & { __decides?: { questions: { id: string; options: string[] }[]; clauses: string[] }[] };
    w.__decides = [];
    class FakeWorker extends EventTarget {
      postMessage(msg: { type: string; requestId?: number; review?: unknown; canary?: unknown; input?: { questions: { id: string; options: string[] }[]; clauses: string[] } }) {
        const reply = (data: unknown, ms = 20) => setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data })), ms);
        if (msg.type === 'warmup') {
          const checks = ['router', 'nli', 'qa'].map((stage) => ({ stage, model: stage, state: 'ready', ms: 5 }));
          reply(msg.canary ? { type: 'ready', report: { profile: 'warm', checks, totalMs: 15 } } : { type: 'ready' });
        }
        if (msg.type === 'enhance') reply({ type: 'result', requestId: msg.requestId, review: msg.review, bundle: { timingsMs: { total: 9 }, memoryProfile: 'warm' } });
        if (msg.type === 'decide') {
          w.__decides!.push(msg.input!);
          if (mode === 'fail') return reply({ type: 'error', requestId: msg.requestId, message: 'model failed' });
          const answers = msg.input!.questions.map((q) => ({ id: q.id, answer: q.options[q.options.length - 1], score: 0.4, margin: 0.2, evidence: '' }));
          reply({ type: 'decided', requestId: msg.requestId, result: { answers, abstained: [], ms: 40, models: ['Xenova/all-MiniLM-L6-v2', 'Xenova/nli-deberta-v3-xsmall'] } }, 120);
        }
      }
      terminate() {}
    }
    Object.defineProperty(window, 'Worker', { value: FakeWorker });
  }, decide);
}

async function reviewWithGatewayCut(page: Page) {
  await page.route('**/api/refine**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await page.getByLabel('Client request').fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeFocused();
}

test('with the gateway cut, "Let AI decide all" uses the on-device models and labels each choice', async ({ page }) => {
  await fakeWorker(page, 'pick-last');
  await reviewWithGatewayCut(page);
  await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
  await expect(page.locator('.open-item')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /decided by .*On-device AI/ })).toBeVisible();
  await expect(page.getByText('Chosen by On-device AI · check it').first()).toBeVisible();
  // Points with nothing to choose between stay the rules' and say so.
  await expect(page.getByText('Chosen by BriefReady’s rules · check it').first()).toBeVisible();

  const decides = await page.evaluate(() => (window as Window & { __decides?: { questions: { id: string; options: string[] }[]; clauses: string[] }[] }).__decides!);
  expect(decides.length).toBeGreaterThan(0);
  const offered = decides.flatMap((d) => d.questions);
  expect(offered.every((q) => q.options.length >= 2)).toBe(true);
  expect(decides[0]!.clauses.length).toBeGreaterThan(0);
  // The model's choice (the last option) is what the brief shows for one of those points.
  const chosen = offered.map((q) => q.options[q.options.length - 1]!);
  const brief = await page.locator('.brief-page').innerText();
  expect(chosen.some((c) => brief.includes(c.replace(/\.$/, '')))).toBe(true);
});

test('when the on-device models fail, every point is labelled as the rules’ and none as on-device AI', async ({ page }) => {
  await fakeWorker(page, 'fail');
  await reviewWithGatewayCut(page);
  await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
  await expect(page.locator('.open-item')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /decided by BriefReady’s rules\./ })).toBeVisible();
  await expect(page.getByText('Chosen by On-device AI · check it')).toHaveCount(0);
  await expect(page.getByText('Chosen by BriefReady’s rules · check it').first()).toBeVisible();
});
