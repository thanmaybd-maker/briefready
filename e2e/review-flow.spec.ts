import { expect, test, type Page } from './fixtures';

const requestText = 'Build a modern website for the Pine Quay print archive quickly.';
const step = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Review steps' }).getByRole('button', { name });

async function review(page: Page) {
  await page.goto('/');
  await page.getByLabel('Client request').fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeFocused();
}

test.describe('intentional AI-unreachable simulation', () => {
  test.use({ allowedConsoleErrors: [/^Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/] });

  test('with every AI unreachable, "Let AI decide all" still answers every point in one update, no flicker', async ({ page }) => {
    const aiCalls: string[] = [];
    await page.route('**/api/refine**', (route) => {
      aiCalls.push(route.request().method());
      return route.abort('internetdisconnected');
    });
    await review(page);
    const before = await page.locator('.open-item').count();
    expect(before).toBeGreaterThan(2);
    // Record every change in the open list: answers must land together, not trickle in one by one.
    await page.evaluate(() => {
      const w = window as Window & { __openCounts?: number[] };
      w.__openCounts = [document.querySelectorAll('.open-item').length];
      new MutationObserver(() => {
        const n = document.querySelectorAll('.open-item').length;
        if (w.__openCounts!.at(-1) !== n) w.__openCounts!.push(n);
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
    await expect(page.locator('.open-item')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /decided by BriefReady’s rules/ })).toBeVisible();
    const counts = await page.evaluate(() => (window as Window & { __openCounts?: number[] }).__openCounts);
    expect(counts).toEqual([before, 0]);
    // With no AI reachable the label says who really chose: the built-in rules, never "AI".
    await expect(page.getByText('Chosen by BriefReady’s rules · check it').first()).toBeVisible();
    expect(aiCalls.length).toBeGreaterThan(0);
  });
});

test('Proceed walks Brief → What changed → Client questions → Send, and every answer shows up everywhere', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await review(page);
  const proceed = page.getByRole('button', { name: /^Proceed: see what changed/ });
  await expect(proceed).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Review steps' })).toBeVisible();
  await proceed.click();

  // Step 2: the original request, the updated request and the findings before → now.
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeFocused();
  await expect(page.locator('.compare__quote')).toContainText(requestText);
  await expect(page.locator('.vmark--unclear').first()).toBeVisible();
  const deadline = page.locator('.ctable__row', { hasText: 'Deadline' });
  await expect(deadline).toHaveClass(/ctable__row--open/);
  await expect(deadline.locator('.vchip')).toHaveText('Unclear');
  const toAsk = await page.locator('.ctable__row--open').count();
  expect(toAsk).toBe(11);
  await page.getByRole('button', { name: new RegExp(`^Proceed: ${Math.min(toAsk, 7)} client question`) }).click();

  // Step 3: one card at a time. Keep the first for the client, tap a reply on the second, drop the third.
  await expect(page.getByRole('heading', { name: 'Client questions', exact: true })).toBeFocused();
  await expect(page.getByRole('img', { name: /Brief readiness \d+ percent/ })).toBeVisible();
  const first = (await page.locator('.qcard__text').textContent())!;
  await page.getByRole('button', { name: /^Ask the client/ }).click();
  await expect(page.locator('.qcard__text')).not.toHaveText(first);
  const second = (await page.locator('.qcard__text').textContent())!;
  const reply = page.locator('.qopt').first();
  const replyText = (await reply.textContent())!.replace(/^A/, '').trim();
  await reply.click();
  await expect(page.locator('.qcard__text')).not.toHaveText(second);
  await expect(page.locator('.ask__streak')).toHaveText('2 in a row');
  await page.keyboard.press('d');
  // Keep the rest with the keyboard until the deck is done.
  while (await page.locator('.qcard').count()) {
    const text = await page.locator('.qcard__text').textContent();
    await page.keyboard.press('k');
    await expect(page.locator('.qcard__text').filter({ hasText: text! })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: 'Ready to send', exact: true })).toBeVisible();
  const readinessLabel = await page.getByRole('img', { name: /Brief readiness \d+ percent/ }).getAttribute('aria-label');
  const readinessMatch = /Brief readiness (\d+) percent/.exec(readinessLabel ?? '');
  expect(readinessMatch).toBeTruthy();
  expect(Number(readinessMatch![1])).toBeLessThan(100);

  // The client message: numbered, lettered quick replies, answered and dropped points left out.
  await page.getByRole('button', { name: 'Copy message for the client', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
  const msg = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  expect(msg).toContain(first.trim());
  expect(msg).not.toContain(second.trim());
  expect(msg).toMatch(/^1\. .+\n {3}A\) /m);
  expect(msg).toContain('Reply with the number and a letter, like “1A, 2C”');
  await expect(page.locator('.send__preview')).toHaveText(msg);

  // Real time: the tapped reply is in What changed, tagged as the person's answer, and in the brief.
  await step(page, /What changed$/).click();
  const answered = page.locator('.ctable__row--you');
  await expect(answered).toHaveCount(1);
  await expect(answered).toContainText(replyText);
  await expect(answered.locator('.tag--you')).toHaveText('Your answer');
  await expect(page.locator('.upd-list')).toContainText(replyText);
  await step(page, /Brief$/).click();
  await expect(page.locator('.bp-list')).toContainText(replyText);
});

test('undo on the client questions step puts the last card back and takes its answer out', async ({ page }) => {
  await review(page);
  await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
  await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
  const first = (await page.locator('.qcard__text').textContent())!;
  await page.locator('.qopt').first().click();
  await expect(page.locator('.qcard__text')).not.toHaveText(first);
  await page.getByRole('button', { name: 'Undo last', exact: true }).click();
  await expect(page.locator('.qcard__text')).toHaveText(first);
  await step(page, /What changed$/).click();
  await expect(page.locator('.ctable__row--you')).toHaveCount(0);
});

test('a click on "Let AI decide all" before the AI check finishes waits for it instead of skipping the AI', async ({ page }) => {
  await page.route('**/api/refine**', async (route) => {
    const r = route.request();
    if (r.method() === 'GET') {
      await new Promise((done) => setTimeout(done, 1500));
      return route.fulfill({ json: { available: true } });
    }
    const body = r.postDataJSON() as { mode?: string; questions?: { id: string; decision: string }[] };
    if (body.mode === 'decide') {
      return route.fulfill({ json: { provider: 'gemini', answers: (body.questions ?? []).map((q) => ({ id: q.id, answer: `Agreed with the client: a plan for ${q.decision}.` })) } });
    }
    return route.fulfill({ json: { additions: [] } });
  });
  await page.goto('/');
  await page.getByLabel('Client request').fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByLabel('Allow cloud AI checks for this brief').check();
  await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
  await expect(page.locator('.open-item')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /decided by Gemini\./ })).toBeVisible();
  await expect(page.getByText('Chosen by Gemini · check it').first()).toBeVisible();
});
