import { expect, test, type Page } from './fixtures';

const requestText = 'Build a website for the Pine Quay print archive.';
const openEditor = (page: Page) => page.getByRole('button', { name: 'Open full editor', exact: true }).click();
const fieldLabel = (page: Page) => page.locator('.guided__field');

test('a pasted request becomes one plain brief; answers, skips and copies behave as the person expects', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.evaluate((s) => navigator.clipboard.writeText(s), requestText);
  const composer = page.getByRole('textbox', { name: 'Client request' });
  await composer.focus();
  await page.keyboard.press('Control+v');
  await expect(composer).toHaveValue(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();

  // One page, no cockpit: the brief, the open points and two copy buttons.
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('#main-workspace').getByText(/Gemini/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Answer one by one', exact: true }).click();
  const answer = page.getByLabel('Your answer', { exact: true });
  await expect(fieldLabel(page)).toHaveText('Deadline');
  await answer.fill('Deliver the archive on 16 April 2027');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await expect(fieldLabel(page)).toHaveText('Pages or screens');
  await answer.fill('THIS UNSAVED ANSWER MUST STAY OUT');
  await page.getByRole('button', { name: /Not sure.*skip/i }).click();
  await expect(fieldLabel(page)).not.toHaveText('Pages or screens');
  await page.getByRole('button', { name: 'Back to brief', exact: true }).click();

  const deadlineRow = page.locator('.bp-row').filter({ has: page.locator('dt', { hasText: /^Deadline$/ }) });
  await expect(deadlineRow).toContainText('Deliver the archive on 16 April 2027');
  await expect(deadlineRow).toContainText('Your answer');
  await expect(page.locator('.open-item', { hasText: 'Pages or screens' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
  const recipient = await context.newPage();
  await recipient.setContent('<label>Blank message<textarea></textarea></label>');
  await recipient.bringToFront();
  const pasted = recipient.getByLabel('Blank message');
  await pasted.focus();
  await recipient.keyboard.press('Control+v');
  const message = await pasted.inputValue();
  expect(message).toContain('Deadline: Deliver the archive on 16 April 2027');
  expect(message).toContain('Pages or screens: To be confirmed');
  expect(message).not.toContain('THIS UNSAVED ANSWER MUST STAY OUT');
  await recipient.close();
  await page.bringToFront();

  // The full editor is still there for experts, and leads back to the brief.
  await openEditor(page);
  await expect(page.getByLabel('Deadline', { exact: true })).toHaveValue('Deliver the archive on 16 April 2027');
  await expect(page.locator('#proof-ledger .proof-text')).toHaveText(requestText);
  await page.getByRole('button', { name: 'Simple view', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

  // Undo takes an answer back and returns its question.
  await deadlineRow.getByRole('button', { name: /Undo/ }).click();
  await expect(page.locator('.open-item', { hasText: 'Deadline' })).toBeVisible();
});

test('the guide uses an edited question and files a 3.js answer under Core features by itself', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill('Build a modern website quickly.');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await openEditor(page);
  await page.getByRole('tab', { name: /Client questions/ }).click();
  const rewritten = 'What launch date can the print curator approve?';
  await page.getByLabel('Question text for Deadline').fill(rewritten);
  await page.getByRole('button', { name: 'Simple view', exact: true }).click();
  await page.getByRole('button', { name: 'Answer one by one', exact: true }).click();
  await expect(page.getByText(rewritten, { exact: true })).toBeVisible();

  for (let position = 0; position < 12 && (await fieldLabel(page).textContent()) !== 'Visual assets and brand'; position++) {
    await page.getByRole('button', { name: /Not sure.*skip/i }).click();
  }
  await expect(fieldLabel(page)).toHaveText('Visual assets and brand');
  const animation = 'Create a 3.js animation of a rotating print block.';
  await page.getByLabel('Your answer', { exact: true }).fill(animation);
  await expect(page.getByText('Core features', { exact: true })).toBeVisible();
  await expect(page.locator('.guided__dest')).toContainText('where this belongs');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await page.getByRole('button', { name: 'Back to brief', exact: true }).click();
  await expect(page.locator('.bp-row', { hasText: 'Core features' })).toContainText(animation);
  // The brand question was not answered, so it stays open for the client.
  await expect(page.locator('.open-item', { hasText: 'Visual assets and brand' })).toBeVisible();
});

test('refinement runs on its own: verified extras and suggested answers appear, and nothing is saved until chosen', async ({ page }) => {
  const suggestPosts: unknown[] = [];
  const reviewPosts: unknown[] = [];
  const leaked: string[] = [];
  const localOrigin = 'http://localhost:4173';
  await page.route('**/*', async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.origin !== localOrigin) {
      leaked.push(r.url());
      return route.abort();
    }
    if (url.pathname !== '/api/refine') return route.continue();
    if (r.method() === 'GET') return route.fulfill({ json: { available: true } });
    const body = r.postDataJSON() as { mode?: string };
    if (body.mode === 'review') {
      reviewPosts.push(body);
      return route.fulfill({ json: { additions: [
        { quote: 'the Pine Quay print archive', decision: 'features', item: 'Browsable print archive' },
        // Not in the request: the browser must drop it even though the gateway sent it.
        { quote: 'with an online shop', decision: 'features', item: 'Online shop' },
      ] } });
    }
    suggestPosts.push(body);
    const decision = (body as { decision?: string }).decision;
    return route.fulfill({ json: { suggestions: decision === 'deadline'
      ? ['To be confirmed: the date', 'Agree the print deadline once the design is approved.']
      : ['To be confirmed: which pages', 'Home, Archive, About and Contact.'] } });
  });

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Client request' }).fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByLabel('Cloud refinement')).toBeChecked();

  await expect(page.getByRole('heading', { name: 'Also spotted', exact: true })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: 'Browsable print archive' })).toBeVisible();
  await expect(page.getByText('Online shop')).toHaveCount(0);
  expect(reviewPosts).toEqual([{ mode: 'review', request: requestText, context: expect.any(String) }]);
  await page.getByRole('button', { name: 'Add Browsable print archive', exact: true }).click();
  await expect(page.locator('.bp-row', { hasText: 'Core features' })).toContainText('Browsable print archive');
  await expect(page.locator('.bp-row', { hasText: 'Core features' })).toContainText(/Chosen by (?:Gemini|Cloud AI)/);

  await page.getByRole('button', { name: 'Answer one by one', exact: true }).click();
  const answer = page.getByLabel('Your answer', { exact: true });
  const suggestion = page.getByRole('button', { name: 'Agree the print deadline once the design is approved.' });
  await expect(suggestion).toBeVisible();
  expect(suggestPosts[0]).toEqual({ request: requestText, question: expect.stringMatching(/date/i), decision: 'deadline', currentValue: '' });
  await expect(answer).toHaveValue('');
  await suggestion.click();
  await expect(answer).toHaveValue('Agree the print deadline once the design is approved.');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();

  // "Let AI decide" skips non-answers such as "To be confirmed" and marks its choice for checking.
  await page.getByRole('button', { name: 'Let AI decide', exact: true }).click();
  await page.getByRole('button', { name: 'Back to brief', exact: true }).click();
  const row = (label: string) => page.locator('.bp-row').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) });
  await expect(row('Deadline')).toContainText('Agree the print deadline once the design is approved.');
  await expect(row('Deadline')).toContainText('Your answer');
  await expect(row('Pages or screens')).toContainText('Home, Archive, About and Contact.');
  await expect(row('Pages or screens')).toContainText(/Chosen by (?:AI|Cloud AI[^·]*) · check it/);
  await expect(page.locator('#guided-heading')).toBeVisible();
  expect(leaked).toEqual([]);
});

test('"Let AI decide all" settles every open point and the AI prompt copy lists them as chosen', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('Client request').fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
  await expect(page.locator('.open-item')).toHaveCount(0);
  // No gateway in this build, so the built-in rules choose, and the label says so.
  await expect(page.getByText('Chosen by BriefReady’s rules · check it').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  await page.getByRole('button', { name: 'Copy as AI prompt', exact: true }).click();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toMatch(/^Build a website for my client\./);
  expect(prompt).toContain('These issues are not resolved');
  expect(prompt).toContain('Ask me about each unresolved issue before implementing it.');
  expect(prompt).toContain(requestText);
});

test.describe('compulsory local models', () => {
  test.use({ localAi: true });

  test('start loading while the person types, then add what they find for the person to accept', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as Window & { __messages?: string[] };
      w.__messages = [];
      class FakeWorker extends EventTarget {
        postMessage(msg: { type: string; requestId?: number; review?: { request: string; findings: unknown[] } }) {
          w.__messages!.push(msg.type);
          if (msg.type === 'warmup') {
            const report = {
              profile: 'warm',
              totalMs: 60,
              checks: ['router', 'nli', 'qa'].map((stage) => ({ stage, model: stage, state: 'ready', ms: 20 })),
            };
            setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ready', report } })), 20);
          }
          if (msg.type === 'enhance') setTimeout(() => {
            const r = msg.review!;
            const q = 'the Pine Quay print archive';
            const s = r.request.indexOf(q);
            const extra = { id: 'ai-1', decision: 'features', kind: 'item', label: 'unclear', value: 'Print archive search', spans: [{ doc: 'request', start: s, end: s + q.length, text: q }], reason: 'Found by the local check.', source: 'ai' };
            this.dispatchEvent(new MessageEvent('message', { data: { type: 'result', requestId: msg.requestId, review: { ...r, findings: [...r.findings, extra] }, bundle: { timingsMs: { total: 9 }, memoryProfile: 'warm' } } }));
          }, 600);
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: FakeWorker });
    });
    await page.goto('/');
    await page.getByLabel('Client request').pressSequentially('Build');
    await expect.poll(() => page.evaluate(() => (window as Window & { __messages?: string[] }).__messages)).toContain('warmup');
    await page.getByLabel('Client request').fill(requestText);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Checking for anything missed' })).toBeVisible();
    await expect(page.locator('.spotted__text', { hasText: 'Print archive search' })).toBeVisible();
    await page.getByRole('button', { name: 'Add Print archive search', exact: true }).click();
    await expect(page.locator('.bp-row', { hasText: 'Core features' })).toContainText('Print archive search');
  });
});

test('a static GitHub Pages mount without a gateway makes no API calls and the guide still works', async ({ page, request, baseURL }) => {
  const publicSite = 'https://briefready-fixture.github.io/briefready/';
  const unexpected: string[] = [];
  await page.route('**/*', async (route) => {
    const r = route.request();
    const target = new URL(r.url());
    const relative = target.pathname.slice('/briefready/'.length);
    if (!r.url().startsWith(publicSite) || r.method() !== 'GET' || r.postData() || target.search
        || !/^(?:|assets\/[\w.-]+|favicon\.svg)$/.test(relative)) {
      unexpected.push(r.method() + ' ' + r.url());
      return route.abort();
    }
    return route.fulfill({ response: await request.get(new URL(relative, baseURL).href) });
  });
  await page.goto(publicSite);
  await page.getByLabel('Client request').fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Answer one by one', exact: true }).click();
  await page.getByLabel('Your answer', { exact: true }).fill('Before the print fair in April');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await page.getByRole('button', { name: 'Back to brief', exact: true }).click();
  await expect(page.locator('.bp-row').filter({ has: page.locator('dt', { hasText: /^Deadline$/ }) })).toContainText('Before the print fair in April');
  expect(unexpected).toEqual([]);
});
