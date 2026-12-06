import { expect, test, type Page } from '@playwright/test';

const requestText = 'Build a website for the Pine Quay print archive.';
const goToEditor = (page: Page) => page.getByRole('button', { name: 'Open full editor', exact: true }).click();

test('a pasted request becomes a guided draft with an editable answer, a skipped question and a copy that pastes elsewhere', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.evaluate((s) => navigator.clipboard.writeText(s), requestText);
  const composer = page.getByRole('textbox', { name: 'Client request' });
  await composer.focus();
  await page.keyboard.press('Control+v');
  await expect(composer).toHaveValue(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review open questions', exact: true }).click();
  const answer = page.getByLabel('Your answer', { exact: true });
  const destination = page.getByLabel('Save this answer under', { exact: true });
  await expect(destination).toHaveValue('deadline');
  await answer.fill('Deliver the archive on 16 April 2027');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await expect(destination).toHaveValue('pages');
  await answer.fill('THIS UNSAVED ANSWER MUST STAY OUT');
  await page.getByRole('button', { name: /Not sure.*skip/i }).click();
  await expect(destination).not.toHaveValue('pages');
  await goToEditor(page);
  await expect(page.getByLabel('Deadline', { exact: true })).toHaveValue('Deliver the archive on 16 April 2027');
  await expect(page.locator('#proof-ledger .proof-text')).toHaveText(requestText);
  await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
  await expect(page.getByText('Brief copied', { exact: true })).toBeVisible();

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

  await page.getByRole('button', { name: 'Guided review', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open full editor' })).toBeVisible();
  await goToEditor(page);
  await expect(page.getByLabel('Deadline', { exact: true })).toHaveValue('Deliver the archive on 16 April 2027');
});

test('the guide respects an edited question and routes a Three.js answer to the intended brief field', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Client request').fill('Build a modern website quickly.');
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await goToEditor(page);
  await page.getByRole('tab', { name: /Client questions/ }).click();
  const rewritten = 'What launch date can the print curator approve?';
  await page.getByLabel('Question text for Deadline').fill(rewritten);
  await page.getByRole('button', { name: 'Guided review', exact: true }).click();
  await page.getByRole('button', { name: 'Review open questions', exact: true }).click();
  await expect(page.getByText(rewritten, { exact: true })).toBeVisible();

  const destination = page.getByLabel('Save this answer under', { exact: true });
  // Reach the actual brand question, even if editorial priority changes.
  for (let position = 0; position < 12 && (await destination.inputValue()) !== 'assets'; position++) {
    await page.getByRole('button', { name: /Not sure.*skip/i }).click();
  }
  await expect(destination).toHaveValue('assets');
  const animation = 'Create a 3.js animation of a rotating print block.';
  await page.getByLabel('Your answer', { exact: true }).fill(animation);
  const save = page.getByRole('button', { name: 'Save and continue', exact: true });
  await expect(save).toBeDisabled();
  await destination.selectOption({ label: 'Core features' });
  await save.click();
  await goToEditor(page);
  await expect(page.getByLabel('Core features', { exact: true })).toHaveValue(animation);
  await expect(page.locator('#proof-ledger .proof-text')).toHaveText('Build a modern website quickly.');
  await expect(page.getByRole('button', { name: 'Edit Visual assets and brand', exact: true })).toBeVisible();
});

test('Gemini runs on its own: it adds verified extras to the summary and suggests answers, but saves nothing until chosen', async ({ page }) => {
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
    expect(r.method()).toBe('POST');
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
    return route.fulfill({ json: { suggestions: ['Confirm a print deadline on 21 May.'] } });
  });

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Client request' }).fill(requestText);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();

  // Second layer on the summary: quote checked against the request, labelled as a suggestion.
  await expect(page.getByRole('heading', { name: 'Gemini also noticed', exact: true })).toBeVisible();
  await expect(page.getByText('Browsable print archive', { exact: true })).toBeVisible();
  await expect(page.getByText('Online shop', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Suggested by Gemini/)).toBeVisible();
  await expect(page.getByText(/sent to Google/)).toBeVisible();
  expect(reviewPosts).toEqual([{ mode: 'review', request: requestText, context: expect.any(String) }]);
  await page.getByRole('button', { name: 'Add to Core features', exact: true }).click();
  await expect(page.getByText('Added to Core features', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Review open questions', exact: true }).click();
  const answer = page.getByLabel('Your answer', { exact: true });
  const suggestion = page.getByRole('button', { name: /Confirm a print deadline on 21 May/ });
  // Always on: suggestions arrive without a click, and only the request and this question are sent.
  await expect(suggestion).toBeVisible();
  expect(suggestPosts).toEqual([{ request: requestText, question: expect.stringMatching(/date/i), decision: 'deadline', currentValue: '' }]);
  await expect(answer).toHaveValue('');

  await answer.fill('Late May, awaiting workshop dates');
  await page.getByRole('button', { name: 'Ask Gemini to improve my answer', exact: true }).click();
  await expect.poll(() => suggestPosts.length).toBe(2);
  expect(suggestPosts[1]).toEqual({ request: requestText, question: expect.stringMatching(/date/i), decision: 'deadline', currentValue: 'Late May, awaiting workshop dates' });
  await expect(answer).toHaveValue('Late May, awaiting workshop dates');

  await suggestion.click();
  await expect(answer).toHaveValue('Confirm a print deadline on 21 May.');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await goToEditor(page);
  await expect(page.getByLabel('Deadline', { exact: true })).toHaveValue('Confirm a print deadline on 21 May.');
  await expect(page.getByLabel('Core features', { exact: true })).toHaveValue(/Browsable print archive/);
  await expect(page.locator('#proof-ledger .proof-text')).toHaveText(requestText);
  expect(leaked).toEqual([]);
});

test('a static GitHub Pages mount serves a private guided journey and local examples without a Gemini proxy', async ({ page, request, baseURL }) => {
  const publicSite = 'https://briefready-fixture.github.io/briefready/';
  const unexpected: string[] = [];
  // Serve only local production files into this synthetic Pages origin. A mistaken API call is recorded and blocked.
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
  await page.getByRole('button', { name: 'Review open questions', exact: true }).click();
  await page.getByText('Example answers', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Send to Gemini', exact: true })).toHaveCount(0);
  await page.getByLabel('Your answer', { exact: true }).fill('Before the print fair in April');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await goToEditor(page);
  await expect(page.getByLabel('Deadline', { exact: true })).toHaveValue('Before the print fair in April');
  expect(unexpected).toEqual([]);
});
