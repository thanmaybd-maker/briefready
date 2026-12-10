import { expect, test } from './fixtures';

// Improvement 1 with the REAL reply engine (no mock): the client answers the numbered questions the app
// itself sent, the brief updates with quoted answers, the next client message asks only what is still
// open, and pasting the same reply twice applies nothing.
const REQUEST =
  'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. ' +
  'Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

function numberOf(message: string, pattern: RegExp): number {
  const line = message.split(/\r?\n/).find((l) => /^\s*\d+[.)]\s/.test(l) && pattern.test(l));
  expect(line, `the copied client message should ask about ${pattern}`).toBeTruthy();
  return Number(/^\s*(\d+)/.exec(line!)![1]);
}

test.describe('Improvement 1 — reply merge with the real engine', () => {
  test('numbered answers update the brief, close those questions, and a duplicate paste applies nothing', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }

    // The client answers in the order of the message the app copied.
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    const sent = await page.evaluate(() => navigator.clipboard.readText());
    const nDate = numberOf(sent, /date|go live|launch/i);
    const nBudget = numberOf(sent, /budget/i);
    const reply = `${nDate}. 20 Dec please\n${nBudget}. 45k is final\nAlso add a WhatsApp chat button. Thanks!`;

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();

    // Each proposed change is visible with the client's own words.
    const review = page.locator('.reply-review__col--changes');
    await expect(review.getByText('20 Dec please').first()).toBeVisible();
    await expect(review.getByText('45k is final').first()).toBeVisible();
    await expect(review.getByText(/WhatsApp chat button/).first()).toBeVisible();

    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    // The brief now carries the answers.
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const brief = await page.evaluate(() => navigator.clipboard.readText());
    expect(brief).toContain('20 Dec');
    expect(brief).toContain('45k');
    expect(brief).toMatch(/WhatsApp chat button/i);

    // Deadline and budget are no longer open; the blog question still is.
    await expect(page.getByRole('heading', { name: 'Still open' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Answer Deadline' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Answer Budget' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Answer Core features' })).toBeVisible();

    // The next client message asks only what is still open: no date, no budget question.
    await page.getByRole('button', { name: 'Copy questions for client' }).click();
    const next = await page.evaluate(() => navigator.clipboard.readText());
    expect(next).not.toMatch(/What exact date/i);
    expect(next).not.toMatch(/maximum budget/i);
    expect(next).toMatch(/blog/i);

    // Pasting the same reply again changes nothing.
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByText(/This reply is already merged/i)).toBeVisible();
  });
});
